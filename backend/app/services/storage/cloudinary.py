from __future__ import annotations

import asyncio
from io import BytesIO
import logging
import time
from urllib.parse import unquote, urlsplit
from uuid import uuid4

from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
import httpx
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import settings, upload_directory

logger = logging.getLogger(__name__)
IMAGE_SIGNATURES = {
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "image/gif": (b"GIF87a", b"GIF89a"),
    "image/webp": (b"RIFF",),
}
SAFE_SUFFIX = {"image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "image/webp": ".webp"}


async def read_image_bytes(file: UploadFile) -> bytes:
    upload_limit_mb = min(settings.max_upload_mb, 4) if settings.environment == "production" else settings.max_upload_mb
    max_bytes = upload_limit_mb * 1024 * 1024
    content = await file.read(max_bytes + 1)
    if len(content) > max_bytes:
        raise HTTPException(413, f"Image exceeds the {upload_limit_mb} MB upload limit")
    return content


def sanitized_image(content: bytes, content_type: str) -> tuple[bytes, str]:
    output_content_type = content_type
    signatures = IMAGE_SIGNATURES[content_type]
    valid_signature = any(content.startswith(signature) for signature in signatures)
    if content_type == "image/webp":
        valid_signature = valid_signature and len(content) >= 12 and content[8:12] == b"WEBP"
    if not valid_signature:
        raise HTTPException(status_code=415, detail="File content does not match its declared image type")

    # Fully decode and re-encode every upload. This rejects corrupt/polyglot
    # files, removes EXIF/GPS metadata, normalizes orientation, and prevents
    # browser delivery of attacker-controlled trailing bytes.
    try:
        Image.MAX_IMAGE_PIXELS = settings.max_image_megapixels * 1_000_000
        with Image.open(BytesIO(content)) as source:
            source.verify()
        with Image.open(BytesIO(content)) as source:
            if source.width * source.height > settings.max_image_megapixels * 1_000_000:
                raise HTTPException(status_code=413, detail="Image dimensions are too large")
            image = ImageOps.exif_transpose(source)
            image.info.clear()
            output = BytesIO()
            if content_type == "image/png":
                image.save(output, format="PNG", optimize=True)
            elif content_type == "image/webp":
                image.convert("RGB").save(output, format="WEBP", quality=88, method=6)
            else:
                # Animated GIF evidence is intentionally flattened to a safe
                # still JPEG; evidence workflows only require one clear frame.
                image.convert("RGB").save(output, format="JPEG", quality=90, optimize=True)
                output_content_type = "image/jpeg"
            content = output.getvalue()
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(status_code=415, detail="Image is corrupt or unsafe to process") from exc

    return content, output_content_type


def cloudinary_options() -> dict:
    name, key, secret = settings.cloudinary_cloud_name, settings.cloudinary_api_key, settings.cloudinary_api_secret
    if not all((name, key, secret)) and settings.cloudinary_url:
        config = urlsplit(settings.cloudinary_url)
        name, key, secret = config.hostname, unquote(config.username or ""), unquote(config.password or "")
    if all((name, key, secret)):
        return {"cloud_name": name, "api_key": key, "api_secret": secret, "secure": True}
    return {}


def community_upload_directory():
    root = upload_directory()
    return root.with_name(f"{root.name}-community")


async def store_image(file: UploadFile, *, community=False) -> dict:
    if file.content_type not in IMAGE_SIGNATURES:
        raise HTTPException(415, "Only JPEG, PNG, WebP, and GIF images are supported")
    content, content_type = await asyncio.to_thread(sanitized_image, await read_image_bytes(file), file.content_type)
    options = cloudinary_options()
    if options:
        import cloudinary.uploader

        try:
            result = await asyncio.wait_for(asyncio.to_thread(
                cloudinary.uploader.upload,
                content,
                folder="urbanfix/community" if community else "urbanfix/evidence",
                resource_type="image",
                type="authenticated" if community else "upload",
                use_filename=False,
                unique_filename=True,
                overwrite=False,
                **options,
            ), timeout=30)
            if community:
                return {"public_id": result["public_id"], "format": result["format"]}
            return {"url": result["secure_url"]}
        except Exception as exc:
            logger.warning("Cloudinary upload failed: %s", type(exc).__name__)
            if settings.environment == "production":
                raise HTTPException(502, "Image storage is temporarily unavailable") from exc

    if settings.environment == "production":
        raise HTTPException(503, "Image storage is not configured")

    upload_root = community_upload_directory() if community else upload_directory()
    upload_root.mkdir(parents=True, exist_ok=True)
    file_name = f"{uuid4().hex}{SAFE_SUFFIX[content_type]}"
    await asyncio.to_thread((upload_root / file_name).write_bytes, content)
    if community:
        return {"file_name": file_name, "content_type": content_type}
    return {"url": f"/uploads/{file_name}"}


async def store_upload(file: UploadFile | None) -> str | None:
    if file is not None:
        return (await store_image(file))["url"]
    return None


async def community_image_response(photo):
    headers = {"Cache-Control": "private, no-store"}
    if "file_name" in photo and settings.environment != "production":
        path = community_upload_directory() / photo["file_name"]
        if path.is_file():
            return FileResponse(path, media_type=photo["content_type"], headers=headers)
    if "public_id" in photo and (options := cloudinary_options()):
        from cloudinary.utils import private_download_url
        signed_url = private_download_url(photo["public_id"], photo["format"], resource_type="image",
                                          type="authenticated", expires_at=int(time.time()) + 60, **options)
        # Keep the storage URL private. Each fresh delivery must pass the post visibility check.
        try:
            async with httpx.AsyncClient(timeout=10) as client, client.stream("GET", signed_url) as upstream:
                if upstream.status_code == 404:
                    raise HTTPException(404, "Photo not available")
                upstream.raise_for_status()
                mime = upstream.headers.get("content-type", "").split(";")[0]
                if mime not in SAFE_SUFFIX:
                    raise HTTPException(502, "Photo is temporarily unavailable")
                content = bytearray()
                async for chunk in upstream.aiter_bytes():
                    content.extend(chunk)
                    if len(content) > 16 * 1024 * 1024:
                        raise HTTPException(502, "Photo is temporarily unavailable")
            return Response(bytes(content), media_type=mime, headers=headers)
        except httpx.HTTPError as exc:
            logger.warning("Community media delivery failed: %s", type(exc).__name__)
            raise HTTPException(502, "Photo is temporarily unavailable") from exc
    raise HTTPException(404, "Photo not available")
