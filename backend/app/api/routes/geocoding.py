from datetime import timedelta
from hashlib import sha256
from typing import Optional

import httpx

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.config import settings
from app.core.rate_limit import throttle, reserve_interval
from app.core.security import require_admin
from app.services.audit import record_audit_event
from app.db.repository import civic_repo, now_utc

router = APIRouter(prefix="/api/geo", tags=["geocoding"])


@router.get("/reverse")
async def reverse_geocode(
    request: Request,
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
):
    await throttle(request, "reverse", 20)
    if not settings.reverse_geocoder_url:
        raise HTTPException(503, "Address lookup is unavailable. Select the city manually.")
    lat, lon = round(latitude, 3), round(longitude, 3)
    provider = sha256(settings.reverse_geocoder_url.encode()).hexdigest()[:12]
    cache_key = f"coarse:{provider}:{lat:.3f},{lon:.3f}"
    cached = await civic_repo.find_one("geocoding_cache", "cache_key", cache_key)
    if cached and cached["expires_at"] > now_utc():
        return cached["result"] | {"latitude": lat, "longitude": lon}
    await reserve_interval("reverse-upstream", 1)
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(
                settings.reverse_geocoder_url,
                params={"lat": lat, "lon": lon, "format": "jsonv2", "addressdetails": 1, "zoom": 16, "accept-language": "en"},
                headers={"User-Agent": settings.reverse_geocoder_user_agent},
            )
            response.raise_for_status()
            address = response.json()["address"]
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, "Address lookup is temporarily unavailable") from exc
    city_name = address.get("city") or address.get("town") or address.get("county")
    neighborhood = address.get("neighbourhood") or address.get("suburb") or address.get("village")
    city = await civic_repo.list_page("cities", query={"name_key": (city_name or "").casefold(),
                                                       "country_key": (address.get("country") or "").casefold()}, limit=2)
    result = {
        "display_name": ", ".join(part for part in (neighborhood, city_name, address.get("state"), address.get("country")) if part),
        "area": neighborhood or city_name,
        "city": city_name, "city_id": city[0]["city_id"] if len(city) == 1 else None,
        "neighborhood": neighborhood, "state": address.get("state"), "country": address.get("country"),
        "source": "OpenStreetMap Nominatim", "attribution": "© OpenStreetMap contributors",
        "created_at": now_utc(),
    }
    await civic_repo.set_record("geocoding_cache", "cache_key", cache_key, {
        "result": result, "expires_at": now_utc() + timedelta(days=7),
    })
    return result | {"latitude": lat, "longitude": lon}


class Bounds(BaseModel):
    west: float = Field(ge=-180, le=180)
    south: float = Field(ge=-90, le=90)
    east: float = Field(ge=-180, le=180)
    north: float = Field(ge=-90, le=90)

    @model_validator(mode="after")
    def ordered(self):
        if self.west >= self.east or self.south >= self.north:
            raise ValueError("Invalid bounding box")
        return self


class CityCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    city_id: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=80)
    name: str = Field(min_length=2, max_length=120)
    region: str = Field(default="", max_length=120)
    country: str = Field(min_length=2, max_length=120)
    bounds: Optional[Bounds] = None
    neighborhoods: list[str] = Field(default_factory=list, max_length=500)


def public_city(row):
    return {key: value for key, value in row.items() if key not in {"name_key", "country_key"}}


@router.get("/cities")
async def cities(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=200)):
    rows = await civic_repo.list_page("cities", skip=(page - 1) * limit, limit=limit + 1, sort=[("city_id", 1)])
    return {"cities": [public_city(row) for row in rows[:limit]], "has_more": len(rows) > limit}


@router.post("/cities", status_code=201)
async def create_city(payload: CityCreate, admin: dict = Depends(require_admin)):
    city = payload.model_dump()
    if any(not name.strip() or len(name.strip()) > 120 for name in payload.neighborhoods):
        raise HTTPException(422, "Neighborhood names must be 1 to 120 characters")
    city["neighborhoods"] = sorted({name.strip().casefold() for name in payload.neighborhoods})
    record = {**city, "name_key": city["name"].strip().casefold(), "country_key": city["country"].strip().casefold()}
    async with civic_repo.transaction() as session:
        if not await civic_repo.upsert_once("cities", "city_id", city["city_id"], record, session=session):
            raise HTTPException(409, "City already exists")
        await record_audit_event("city", city["city_id"], "created", admin, after=city, session=session)
    return city
