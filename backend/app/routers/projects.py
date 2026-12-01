"""
Projects, sharing, and public shared-view endpoints (BE-06, BE-07, API-02, API-03, API-05).
"""
from datetime import datetime, timezone
import logging
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Form
from pydantic import BaseModel
from sqlalchemy import desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
import hashlib

from app.ai.prompts.style_hints import STYLES
from app.auth.dependencies import get_current_user
from app.cache import invalidate_history_cache
from app.config import settings
from app.database.models import Generation, User
from app.database.session import get_db
from app.middleware.rate_limit import RateLimiter
from app.repositories.generation_repository import GenerationRepository
from app.schemas.generation import GenerationOut
from app.schemas.project import ProjectOut
from app.services.storage_service import StorageService
from app.utils.image_utils import validate_image_file, clean_upload_image

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/projects", tags=["Projects"])
shared_router = APIRouter(prefix="/shared", tags=["Shared"])


class ProjectPatchRequest(BaseModel):
    title: str | None = None
    favorite: bool | None = None
    notes: str | None = None


@router.post("/personal", response_model=GenerationOut, status_code=201)
async def create_personal_project(
    image: UploadFile = File(...),
    name: str = Form("My Room"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload a user's own room photo to create a personal room workspace in their Library."""
    validate_image_file(image)
    raw_bytes = await image.read()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(raw_bytes) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Image exceeds {settings.MAX_UPLOAD_SIZE_MB}MB limit.",
        )

    cleaned_bytes, clean_w, clean_h, image_hash = clean_upload_image(raw_bytes)
    storage_key = await StorageService.save_upload_bytes(
        cleaned_bytes,
        "image/jpeg",
        image.filename or "room.jpg",
    )

    clean_name = (name or "").strip()[:80] or "My Room"
    repo = GenerationRepository(db, user_id=current_user.id)
    gen = await repo.create_generation({
        "user_id": current_user.id,
        "title": clean_name,
        "room_type_detected": clean_name,
        "original_image_path": storage_key,
        "original_width": clean_w,
        "original_height": clean_h,
        "image_hash": image_hash,
        "style": "personal",
        "redesign_prompt": "",
        "prompt_version": "personal-v1",
        "provider": "personal",
        "provider_version": "v1",
        "model_used": "personal",
        "model_version": "v1",
        "status": "personal",
        "stage": "personal",
        "processing_time_sec": 0.0,
    })
    gen.root_id = gen.id
    await db.commit()
    await db.refresh(gen)
    invalidate_history_cache(current_user.id)
    return gen


@router.get("")
async def list_projects(
    q: str | None = Query(default=None),
    style: str | None = Query(default=None),
    room: str | None = Query(default=None),
    status: str | None = Query(default=None),
    favorite: bool | None = Query(default=None),
    sort: Literal["updated_desc", "created_desc", "created_asc"] = Query(default="updated_desc"),
    limit: int = Query(default=24, ge=1, le=100),
    cursor: int | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(Generation).where(
        Generation.user_id == current_user.id,
        Generation.parent_generation_id.is_(None),
    )

    if style:
        stmt = stmt.where(Generation.style == style)
    if room:
        stmt = stmt.where(Generation.room_type_detected.ilike(f"%{room}%"))
    if favorite is True:
        stmt = stmt.where(Generation.favorite.is_(True))
    if q:
        like_q = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Generation.title.ilike(like_q),
                Generation.style.ilike(like_q),
                Generation.room_type_detected.ilike(like_q),
                Generation.notes.ilike(like_q),
            )
        )
    if cursor is not None:
        stmt = stmt.where(Generation.id < cursor)

    stmt = stmt.order_by(Generation.id.asc() if sort == "created_asc" else desc(Generation.id)).limit(limit + 1)
    roots = list((await db.execute(stmt)).scalars().all())
    has_more = len(roots) > limit
    roots = roots[:limit]

    repo = GenerationRepository(db)
    items = []
    for root in roots:
        children_stmt = select(Generation).where(
            or_(Generation.root_id == root.id, Generation.parent_generation_id == root.id),
            Generation.id != root.id,
        ).order_by(Generation.id.asc())
        children = list((await db.execute(children_stmt)).scalars().all())
        timeline = [root, *children]

        completed = [g for g in timeline if g.status == "completed" and g.variations]
        latest = completed[-1] if completed else timeline[-1]

        if status and latest.status != status:
            continue

        proj = ProjectOut(
            id=root.id,
            original_image_path=root.original_image_path,
            room_type_detected=root.title or root.room_type_detected,
            style=latest.style,
            created_at=root.created_at,
            last_updated_at=latest.created_at,
            version_count=len(timeline),
            latest_generation=GenerationOut.model_validate(latest),
        )
        items.append(proj.model_dump())

    next_cursor = roots[-1].id if (has_more and roots) else None
    return {"items": items, "next_cursor": next_cursor}


@router.patch("/{project_id}")
async def patch_project(
    project_id: int,
    body: ProjectPatchRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    gen = (await db.execute(select(Generation).where(Generation.id == project_id))).scalar_one_or_none()
    if not gen:
        raise HTTPException(status_code=404, detail="Project not found")
    if gen.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")

    if body.title is not None:
        gen.title = body.title.strip()[:120] or None
    if body.favorite is not None:
        gen.favorite = bool(body.favorite)
    if body.notes is not None:
        gen.notes = body.notes[:2000]

    await db.commit()
    invalidate_history_cache(current_user.id)
    return {"id": gen.id, "title": gen.title, "favorite": gen.favorite, "notes": gen.notes}


@router.post("/{project_id}/share")
async def create_share_link(
    project_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    gen = (await db.execute(select(Generation).where(Generation.id == project_id))).scalar_one_or_none()
    if not gen:
        raise HTTPException(status_code=404, detail="Project not found")
    if gen.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")

    if not gen.share_token:
        gen.share_token = secrets.token_urlsafe(16)[:22]
        gen.shared_at = datetime.now(timezone.utc)
        await db.commit()

    return {"token": gen.share_token, "url": f"/s/{gen.share_token}"}


@router.delete("/{project_id}/share", status_code=204)
async def revoke_share_link(
    project_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    gen = (await db.execute(select(Generation).where(Generation.id == project_id))).scalar_one_or_none()
    if not gen:
        raise HTTPException(status_code=404, detail="Project not found")
    if gen.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")

    gen.share_token = None
    gen.shared_at = None
    await db.commit()
    return None


@shared_router.get("/{token}", dependencies=[Depends(RateLimiter("shared_view", 120, 3600))])
async def get_shared_design(token: str, db: AsyncSession = Depends(get_db)):
    gen = (await db.execute(select(Generation).where(Generation.share_token == token))).scalar_one_or_none()
    if not gen:
        raise HTTPException(status_code=404, detail="Shared design not found or link was turned off")

    children = list(
        (
            await db.execute(
                select(Generation)
                .where(Generation.root_id == gen.id, Generation.status == "completed")
                .order_by(Generation.id.desc())
            )
        ).scalars().all()
    )
    target = next((c for c in children if c.variations), gen)
    variation = target.variations[0] if target.variations else None
    if not variation:
        raise HTTPException(status_code=404, detail="No completed image available for this shared design")

    style_info = STYLES.get(target.style, {})
    return {
        "original_url": StorageService.resolve_public_url(gen.original_image_path),
        "result_url": StorageService.resolve_public_url(variation.image_path),
        "style": target.style,
        "style_name": style_info.get("name", target.style.replace("_", " ").title()),
        "room_type": gen.room_type_detected or "Room",
        "created_at": target.created_at,
    }
