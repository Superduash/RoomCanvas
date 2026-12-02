"""
DesignOptions v2 schema, sanitization, conflict checks, and server-side phrase tables (CU-01..CU-05).
"""
import re
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, Field

ROOM_TYPES = (
    "living_room",
    "bedroom",
    "dining_room",
    "kitchen",
    "home_office",
    "kids_room",
    "entryway",
    "other",
)

MOOD_PHRASES: dict[str, str] = {
    "cosy": "warm, soft and cosy",
    "bright_airy": "bright and airy",
    "calm": "calm and uncluttered",
    "bold": "confident, strong colour",
    "warm": "warm tones",
    "minimal": "minimal, few objects",
    "luxurious": "polished, rich materials",
}

HOUSEHOLD_PHRASES: dict[str, str] = {
    "kids": "tough, easy-clean fabrics and rounded corners",
    "pets": "scratch-resistant fabrics, no fragile items at floor level",
    "work_from_home": "a proper desk and good task light",
    "older_people": "stable furniture with clear walking paths, no low seats",
}

LIGHTING_PHRASES: dict[str, str] = {
    "keep": "",
    "warm": "warm ambient lighting (around 2700K–3000K)",
    "cool": "crisp neutral-cool lighting",
    "daylight": "bright natural daylight feel",
}

_INJECTION_PATTERNS = [
    re.compile(r"(?i)\bignore\s+(all\s+)?(the\s+)?(above|previous|prior)\b.*"),
    re.compile(r"(?i)\byou\s+are\s+now\b.*"),
    re.compile(r"(?i)\bsystem\s*:\s*.*"),
    re.compile(r"(?i)\bforget\s+(everything|all\s+instructions)\b.*"),
]


def sanitize_user_text(text: str | None) -> str:
    if not text:
        return ""
    cleaned = "".join(ch for ch in text if ord(ch) >= 32)
    for pat in _INJECTION_PATTERNS:
        cleaned = pat.sub("", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def _dedupe_casefold(items: list[str], max_items: int, max_item_len: int, field_name: str) -> list[str]:
    if len(items) > max_items:
        raise HTTPException(
            status_code=422,
            detail={"code": "LIMIT_EXCEEDED", "message": f"{field_name} allows at most {max_items} items."},
        )
    seen: set[str] = set()
    out: list[str] = []
    for raw in items:
        clean = sanitize_user_text(raw)
        if not clean:
            continue
        if len(clean) > max_item_len:
            raise HTTPException(
                status_code=422,
                detail={"code": "LIMIT_EXCEEDED", "message": f"Each item in {field_name} must be {max_item_len} characters or fewer."},
            )
        key = clean.casefold()
        if key not in seen:
            seen.add(key)
            out.append(clean)
    return out


class DesignOptions(BaseModel):
    v: int = 2
    room_type: Literal[
        "living_room", "bedroom", "dining_room", "kitchen",
        "home_office", "kids_room", "entryway", "other"
    ] | None = None
    change_level: Literal["light", "balanced", "full"] = "balanced"
    style_id: str | None = None
    accent_style_id: str | None = None
    style_text: str | None = Field(None, max_length=80)
    moods: list[str] = []
    colors: list[str] = []
    wall_color: str | None = None
    lighting: Literal["keep", "warm", "cool", "daylight"] = "keep"
    must_have: list[str] = []
    avoid: list[str] = []
    keep_items: list[str] = []
    remove_items: list[str] = []
    household: list[Literal["kids", "pets", "work_from_home", "older_people"]] = []
    room_width_ft: float | None = Field(None, ge=3, le=60)
    room_length_ft: float | None = Field(None, ge=3, le=60)
    notes: str | None = Field(None, max_length=300)
    currency: str | None = None
    inspiration_image_id: int | None = None
    refine_mode: Literal["add_remove", "modify", "redesign"] | None = None

    def validate_and_clean(self) -> "DesignOptions":
        cleaned = self.model_copy()
        cleaned.style_text = sanitize_user_text(self.style_text)[:80] or None
        if self.style_text and len(sanitize_user_text(self.style_text)) > 80:
            raise HTTPException(status_code=422, detail={"code": "LIMIT_EXCEEDED", "message": "Custom style must be 80 characters or fewer."})

        if self.notes and len(sanitize_user_text(self.notes)) > 300:
            raise HTTPException(status_code=422, detail={"code": "LIMIT_EXCEEDED", "message": "Notes must be 300 characters or fewer."})
        cleaned.notes = sanitize_user_text(self.notes) or None
        cleaned.wall_color = sanitize_user_text(self.wall_color)[:40] or None

        cleaned.moods = _dedupe_casefold(self.moods, 3, 30, "moods")
        cleaned.colors = _dedupe_casefold(self.colors, 3, 30, "colors")
        cleaned.must_have = _dedupe_casefold(self.must_have, 6, 30, "must_have")
        cleaned.avoid = _dedupe_casefold(self.avoid, 6, 30, "avoid")
        cleaned.keep_items = _dedupe_casefold(self.keep_items, 20, 60, "keep_items")
        cleaned.remove_items = _dedupe_casefold(self.remove_items, 20, 60, "remove_items")

        if cleaned.style_text and cleaned.style_id and cleaned.accent_style_id:
            raise HTTPException(
                status_code=422,
                detail={"code": "OPTION_CONFLICT", "message": "Choose either a custom style or two styles, not both."},
            )

        # Conflict checks (must_have vs avoid; keep_items vs remove_items)
        avoid_map = {a.casefold(): a for a in cleaned.avoid}
        for item in cleaned.must_have:
            if item.casefold() in avoid_map:
                raise HTTPException(
                    status_code=422,
                    detail={
                        "code": "OPTION_CONFLICT",
                        "message": f"'{item}' is in both Must have and Avoid.",
                        "item": item,
                    },
                )

        remove_map = {r.casefold(): r for r in cleaned.remove_items}
        for item in cleaned.keep_items:
            if item.casefold() in remove_map:
                raise HTTPException(
                    status_code=422,
                    detail={
                        "code": "OPTION_CONFLICT",
                        "message": f"'{item}' is marked both Keep and Remove.",
                        "item": item,
                    },
                )

        return cleaned


def from_legacy_customization(customization, style_id: str | None = None) -> DesignOptions:
    """Map legacy CustomizationOptions into DesignOptions v2 cleanly."""
    if isinstance(customization, DesignOptions):
        return customization.validate_and_clean()

    if customization is None:
        return DesignOptions(style_id=style_id).validate_and_clean()

    lighting_raw = (getattr(customization, "lighting_preference", None) or "keep").lower()
    lighting_map = {
        "warm": "warm",
        "cool": "cool",
        "natural daylight": "daylight",
        "daylight": "daylight",
    }
    lighting = lighting_map.get(lighting_raw, "keep")

    colors = []
    if getattr(customization, "color_preference", None):
        colors = [str(customization.color_preference)[:30]]

    raw_width = getattr(customization, "room_width_ft", None)
    raw_length = getattr(customization, "room_length_ft", None)
    width = raw_width if (raw_width and 3 <= raw_width <= 60) else None
    length = raw_length if (raw_length and 3 <= raw_length <= 60) else None

    opts = DesignOptions(
        style_id=getattr(customization, "style_override", None) or style_id,
        must_have=list(getattr(customization, "must_have_furniture", []) or [])[:6],
        avoid=list(getattr(customization, "avoid", []) or [])[:6],
        colors=colors,
        lighting=lighting,  # type: ignore[arg-type]
        room_width_ft=width,
        room_length_ft=length,
        refine_mode=getattr(customization, "refine_mode", None),
    )
    return opts.validate_and_clean()
