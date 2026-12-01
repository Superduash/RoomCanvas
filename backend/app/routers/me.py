"""
Room-aware options, user preferences, data export, and full account+storage deletion (CU-07, CU-08, API-07).
"""
import io
import json
import logging
import zipfile
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.cache import invalidate_history_cache
from app.database.models import Generation, User
from app.database.session import get_db
from app.services.storage_service import StorageService

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Options & User"])

ROOM_MUST_HAVE_OPTIONS: dict[str, list[str]] = {
    "living_room": ["Sofa", "Armchair", "Coffee table", "TV unit", "Bookshelf", "Rug", "Curtains", "Plants", "Floor lamp"],
    "bedroom": ["Bed", "Bedside tables", "Wardrobe", "Dresser", "Reading chair", "Rug", "Curtains", "Mirror", "Plants"],
    "dining_room": ["Dining table", "Chairs", "Sideboard", "Pendant light", "Rug", "Plants"],
    "kitchen": ["Counter stools", "Pendant lights", "Herb pots", "Runner rug"],
    "home_office": ["Desk", "Office chair", "Bookshelf", "Desk lamp", "Rug", "Plants"],
    "kids_room": ["Single bed", "Study desk", "Toy storage", "Soft rug", "Warm night light"],
    "entryway": ["Console table", "Wall mirror", "Bench", "Coat hooks", "Runner rug"],
    "_default": ["Sofa", "Bookshelf", "Dining table", "TV unit", "Plants", "Rug", "Accent chair"],
}

SHARED_AVOID_OPTIONS: list[str] = [
    "Dark colours",
    "Glass surfaces",
    "Open shelving",
    "Heavy curtains",
    "White rugs",
    "Fragile decor",
]


@router.get("/options/{room_type}")
async def get_room_options(room_type: str):
    key = room_type.lower().strip()
    must_have = ROOM_MUST_HAVE_OPTIONS.get(key, ROOM_MUST_HAVE_OPTIONS["_default"])
    return {
        "room_type": key,
        "must_have": must_have,
        "avoid": SHARED_AVOID_OPTIONS,
    }


class PreferencesPayload(BaseModel):
    moods: list[str] | None = None
    colors: list[str] | None = None
    avoid: list[str] | None = None
    household: list[str] | None = None
    currency: str | None = None
    units: Literal["metric", "imperial"] | None = None
    change_level: Literal["light", "balanced", "full"] | None = None
    default_budget: Literal["Budget", "Mid", "Premium"] | None = None
    default_lighting: Literal["Warm", "Cool", "Natural"] | None = None


@router.get("/me/preferences")
async def get_my_preferences(user: User = Depends(get_current_user)):
    prefs = {}
    if user.preferences_json:
        try:
            prefs = json.loads(user.preferences_json)
        except Exception:
            prefs = {}
    return {
        "moods": prefs.get("moods", []),
        "colors": prefs.get("colors", []),
        "avoid": prefs.get("avoid", []),
        "household": prefs.get("household", []),
        "currency": user.currency or prefs.get("currency") or "USD",
        "units": user.units or prefs.get("units") or "imperial",
        "change_level": prefs.get("change_level") or "balanced",
        "default_budget": prefs.get("default_budget") or "Mid",
        "default_lighting": prefs.get("default_lighting") or "Warm",
    }


@router.put("/me/preferences")
async def update_my_preferences(
    payload: PreferencesPayload,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    existing = {}
    if user.preferences_json:
        try:
            existing = json.loads(user.preferences_json)
        except Exception:
            existing = {}

    prefs = {
        "moods": (payload.moods if payload.moods is not None else existing.get("moods", []))[:3],
        "colors": (payload.colors if payload.colors is not None else existing.get("colors", []))[:3],
        "avoid": (payload.avoid if payload.avoid is not None else existing.get("avoid", []))[:6],
        "household": (payload.household if payload.household is not None else existing.get("household", []))[:4],
        "change_level": payload.change_level or existing.get("change_level") or "balanced",
        "default_budget": payload.default_budget or existing.get("default_budget") or "Mid",
        "default_lighting": payload.default_lighting or existing.get("default_lighting") or "Warm",
    }
    user.preferences_json = json.dumps(prefs)
    if payload.currency:
        user.currency = payload.currency[:8].upper()
    if payload.units:
        user.units = payload.units
    await db.commit()
    return await get_my_preferences(user)


@router.get("/me/export")
async def export_my_data(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    gens = list((await db.execute(select(Generation).where(Generation.user_id == user.id))).scalars().all())
    buf = io.BytesIO()
    manifest = []
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for g in gens:
            manifest.append({
                "id": g.id,
                "title": g.title,
                "room_type": g.room_type_detected,
                "style": g.style,
                "status": g.status,
                "created_at": g.created_at.isoformat() if g.created_at else None,
                "original_image_path": g.original_image_path,
                "variations": [v.image_path for v in g.variations],
            })
        zf.writestr("projects.json", json.dumps(manifest, indent=2))

    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="roomcanvas-export.zip"'},
    )


@router.delete("/me", status_code=204)
async def delete_my_account(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    gens = list((await db.execute(select(Generation).where(Generation.user_id == user.id))).scalars().all())
    keys_to_delete: set[str] = set()
    for g in gens:
        if g.original_image_path:
            keys_to_delete.add(g.original_image_path)
        for v in g.variations:
            if v.image_path:
                keys_to_delete.add(v.image_path)
            if v.thumb_path:
                keys_to_delete.add(v.thumb_path)
            if v.medium_path:
                keys_to_delete.add(v.medium_path)

    for key in keys_to_delete:
        try:
            StorageService.delete_file_if_exists(key)
        except Exception as exc:
            logger.warning(f"Account delete: could not delete storage key {key}: {exc}")

    await db.delete(user)
    await db.commit()
    invalidate_history_cache(user.id)
    return None
