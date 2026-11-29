from __future__ import annotations

from fastapi import HTTPException

from app.db.repository import civic_repo


def location_filter(city_id=None, neighborhood=None, prefix="location.") -> dict:
    result = {}
    if city_id:
        result[f"{prefix}city_id"] = city_id
    if neighborhood:
        result[f"{prefix}neighborhood"] = neighborhood.strip().casefold()
    return result


async def validate_place(city_id, neighborhood, latitude=None, longitude=None):
    neighborhood = neighborhood.strip().casefold() or None if neighborhood else None
    if (latitude is None) != (longitude is None):
        raise HTTPException(422, "Supply both latitude and longitude")
    if not city_id:
        if neighborhood:
            raise HTTPException(422, "Select a city for this neighborhood")
        return None, None
    city = await civic_repo.find_one("cities", "city_id", city_id)
    if not city:
        raise HTTPException(422, "Unknown city")
    if neighborhood and neighborhood not in city["neighborhoods"]:
        raise HTTPException(422, "Unknown neighborhood in this city")
    if latitude is not None and city.get("bounds"):
        bounds = city["bounds"]
        if not (bounds["west"] <= longitude <= bounds["east"] and bounds["south"] <= latitude <= bounds["north"]):
            raise HTTPException(422, "Coordinates are outside the selected city")
    return city_id, neighborhood
