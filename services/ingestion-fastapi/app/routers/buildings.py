"""Endpoints that share the number of floors of buildings between users."""

from math import ceil, cos, radians
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import delete, select

from app.dependencies import CurrentUserId, DbSession
from app.models import BuildingFloors
from app.schemas import BuildingFloorsBody, MapBox

router = APIRouter(prefix="/api/v1/buildings", tags=["buildings"])

# Positions are stored in steps of 0.00001 degrees, about 1 metre.
STEPS = 100_000
# Outlines move slightly between versions of the map. Closer than this is one building.
SAME_BUILDING_STEPS = 3
MAX_BOX_DEGREES = 0.05
MAX_RESULTS = 5000


@router.get("/floors")
def list_floors(
    box: Annotated[MapBox, Query()], _: CurrentUserId, db: DbSession
) -> list[BuildingFloorsBody]:
    """Return the counts in a part of the map, so that nobody has to name a building."""
    if max(box.east - box.west, box.north - box.south) > MAX_BOX_DEGREES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Ask for at most {MAX_BOX_DEGREES} degrees at a time.",
        )
    rows = db.scalars(
        select(BuildingFloors)
        .where(
            BuildingFloors.latitude.between(box.south * STEPS, box.north * STEPS),
            BuildingFloors.longitude.between(box.west * STEPS, box.east * STEPS),
        )
        .limit(MAX_RESULTS)
    )
    return [
        BuildingFloorsBody(
            longitude=row.longitude / STEPS,
            latitude=row.latitude / STEPS,
            floors=row.floors,
        )
        for row in rows
    ]


@router.post("/floors", status_code=status.HTTP_204_NO_CONTENT)
def save_floors(payload: BuildingFloorsBody, _: CurrentUserId, db: DbSession) -> None:
    """Save a building's number of floors for everyone. The latest answer counts."""
    latitude = round(payload.latitude * STEPS)
    longitude = round(payload.longitude * STEPS)
    # Degrees of longitude get shorter towards the poles.
    across = ceil(SAME_BUILDING_STEPS / max(cos(radians(payload.latitude)), 0.01))
    db.execute(
        delete(BuildingFloors).where(
            BuildingFloors.latitude.between(
                latitude - SAME_BUILDING_STEPS, latitude + SAME_BUILDING_STEPS
            ),
            BuildingFloors.longitude.between(longitude - across, longitude + across),
        )
    )
    db.add(
        BuildingFloors(latitude=latitude, longitude=longitude, floors=payload.floors)
    )
    db.commit()
