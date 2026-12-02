"""
Prompt Builder v2 (PR-01..PR-04, PR-08, PR-10, PR-11).
Builds short, direct, budgeted prompts in code with an applied/dropped report.
Never drops user requirements and never uses 'photorealistic'/'render' slop.
"""
from dataclasses import dataclass, field
from app.ai.prompts.options import (
    DesignOptions,
    HOUSEHOLD_PHRASES,
    LIGHTING_PHRASES,
    MOOD_PHRASES,
    sanitize_user_text,
)
from app.ai.prompts.style_hints import STYLES

PROMPT_VERSION_DESIGN = "design-v2"
PROMPT_VERSION_REFINE = "refine-v2"

PROVIDER_WORD_BUDGETS = {
    "gemini": 320,
    "replicate": 120,
    "cloudflare": 200,
}

CHANGE_LEVEL_TEXT = {
    "light": "Keep every large piece of furniture in its exact place. Update only wall colours, fabrics, rugs, curtains, and small decor.",
    "balanced": "Keep the main large furniture pieces where they make sense, allow rearranging or swapping a few items, and clear away clutter.",
    "full": "Replace the movable furniture and rearrange the layout cleanly while keeping the room's walls, floor, ceiling, windows, and doors unchanged.",
}


@dataclass
class BuiltPrompt:
    text: str
    applied: list[str] = field(default_factory=list)
    dropped: list[str] = field(default_factory=list)
    words: int = 0
    version: str = PROMPT_VERSION_DESIGN


def _word_count(text: str) -> int:
    return len(text.split())


def _resolve_room_items(style_id: str | None, room_type: str | None) -> tuple[str, list[str], list[str], str]:
    style = STYLES.get(style_id or "", {})
    if not style:
        return (style_id or "clean modern", [], [], "")
    rooms = style.get("rooms", {})
    items = list(rooms.get(room_type or "_default") or rooms.get("_default", []))
    palette = [p["name"] for p in style.get("palette", [])]
    tagline = style.get("tagline", "")
    return (style.get("name", style_id or ""), items, palette, tagline)


def build_design_prompt(
    provider: str,
    opts: DesignOptions,
    style_id: str,
    scan: dict | None = None,
    take: int = 1,
) -> BuiltPrompt:
    budget = PROVIDER_WORD_BUDGETS.get(provider.lower(), 320)
    applied: list[str] = []
    dropped: list[str] = []

    room_type = opts.room_type
    if not room_type and scan and isinstance(scan, dict):
        rt = str(scan.get("room_type", "")).lower().replace(" ", "_")
        if rt:
            room_type = rt  # type: ignore[assignment]

    eff_style_id = opts.style_id or style_id
    style_name, style_items, style_palette, _tagline = _resolve_room_items(eff_style_id, room_type)

    # 1. Task & what stays the same
    if opts.style_text and not opts.style_id:
        task_line = f'Edit this photo of a {room_type.replace("_", " ") if room_type else "room"} in a "{opts.style_text}" style.'
        applied.append(f"Style: {opts.style_text}")
    elif eff_style_id in ("auto", "personal", ""):
        task_line = (
            f'Improve and refresh this photo of a {room_type.replace("_", " ") if room_type else "room"} '
            "with a cohesive, natural interior design that suits the room's existing architecture and character. "
            "Clear away any clutter or garbage, enhance the lighting, and elevate the space naturally."
        )
        applied.append("Style: Auto (fit existing room)")
    else:
        task_line = f'Edit this photo of a {room_type.replace("_", " ") if room_type else "room"} in a {style_name} style.'
        applied.append(f"Style: {style_name}")

    # Accent style (CU-04)
    accent_clause = ""
    if opts.accent_style_id and not opts.style_text and opts.accent_style_id in STYLES:
        acc_name, acc_items, acc_pal, _ = _resolve_room_items(opts.accent_style_id, room_type)
        acc_bits = acc_items[:2]
        acc_col = acc_pal[0] if acc_pal else ""
        accent_clause = f"Blend subtle {acc_name} accents: {', '.join(acc_bits)}" + (f" with {acc_col}." if acc_col else ".")
        applied.append(f"Accent style: {acc_name}")

    stays_line = (
        "Keep the exact walls, ceiling, floor lines, windows, doors, camera angle, and natural light direction unchanged. "
        "Never block windows or doorways with tall furniture or TVs."
    )

    # 2. Change level + Keep / Remove
    change_line = CHANGE_LEVEL_TEXT.get(opts.change_level, CHANGE_LEVEL_TEXT["balanced"])
    applied.append(f"Change level: {opts.change_level}")

    if opts.keep_items:
        change_line += f" Keep these existing items: {', '.join(opts.keep_items)}."
        applied.append(f"Keep: {', '.join(opts.keep_items)}")
    if opts.remove_items:
        change_line += f" Remove these items completely and extend the floor/wall naturally behind them: {', '.join(opts.remove_items)}."
        applied.append(f"Remove: {', '.join(opts.remove_items)}")

    # 3. User requirements (highest priority — never dropped)
    req_parts: list[str] = []
    if opts.must_have:
        req_parts.append(f"Must include: {', '.join(opts.must_have)}.")
        applied.append(f"Must have: {', '.join(opts.must_have)}")
    if opts.avoid:
        req_parts.append(f"Do not include: {', '.join(opts.avoid)}.")
        applied.append(f"Avoid: {', '.join(opts.avoid)}")
    if opts.colors:
        req_parts.append(f"User's colour preference: {', '.join(opts.colors)}.")
        applied.append(f"Colours: {', '.join(opts.colors)}")
    if opts.wall_color:
        req_parts.append(f'Paint the walls "{opts.wall_color}".')
        applied.append(f"Walls: {opts.wall_color}")
    if opts.lighting and opts.lighting != "keep":
        lp = LIGHTING_PHRASES.get(opts.lighting, "")
        if lp:
            req_parts.append(f"Lighting: {lp}.")
            applied.append(f"Lighting: {opts.lighting}")
    if opts.room_width_ft and opts.room_length_ft:
        req_parts.append(f"Room size is roughly {opts.room_width_ft:g} by {opts.room_length_ft:g} feet; scale furniture to fit comfortably.")
        applied.append(f"Size: {opts.room_width_ft:g}x{opts.room_length_ft:g} ft")
    if opts.household:
        hh_phrases = [HOUSEHOLD_PHRASES[h] for h in opts.household if h in HOUSEHOLD_PHRASES]
        if hh_phrases:
            req_parts.append(f"Practical needs: {'; '.join(hh_phrases)}.")
            applied.append(f"Household: {', '.join(opts.household)}")
    if opts.notes:
        req_parts.append(f'User note: "{opts.notes}".')
        applied.append("Notes")
    if opts.inspiration_image_id:
        req_parts.append("Use the second image as a mood and colour guide only, keeping this room's layout.")
        applied.append("Inspiration photo")

    req_block = " ".join(req_parts)

    # 4. Mood phrases & Style pack (trimmable)
    mood_list = [MOOD_PHRASES[m] for m in opts.moods if m in MOOD_PHRASES]
    mood_line = f"Mood: {', '.join(mood_list)}." if mood_list else ""
    if opts.moods:
        applied.append(f"Moods: {', '.join(opts.moods)}")

    take_line = ""
    if take > 1:
        take_line = f"Variation {take}: arrange the furniture layout and accent pieces differently from previous takes."

    realism_line = (
        "Looks like a normal phone photo taken in the same room: natural fabric creases, "
        "soft real shadows, everyday wood and textile texture, no text or logos on objects. "
        "Do not change any other elements of the image."
    )

    # Prefer planned items/palette from the room scan so image & Mapped Elements stay aligned
    scan_items: list[str] = []
    scan_palette: list[str] = []
    if scan and isinstance(scan, dict):
        for obj in scan.get("movable_objects") or []:
            if isinstance(obj, dict) and obj.get("item"):
                status = obj.get("purchase_status")
                if status in ("new_purchase", "optional_upgrade", None):
                    scan_items.append(str(obj["item"]).strip())
        for sw in scan.get("color_palette") or []:
            if isinstance(sw, dict) and sw.get("name"):
                scan_palette.append(str(sw["name"]).strip())

    effective_items = scan_items[:4] if scan_items else style_items
    effective_palette = scan_palette[:3] if (scan_palette and not opts.colors) else style_palette

    # Build with progressive trimming to fit provider word budget
    def assemble(item_count: int, include_realism: bool, include_mood: bool) -> str:
        chosen_items = effective_items[:item_count]
        style_parts = []
        if chosen_items:
            style_parts.append(f"Include these design elements: {', '.join(chosen_items)}.")
        if effective_palette and item_count >= 2:
            style_parts.append(f"Palette: {', '.join(effective_palette[:3])}.")
        if accent_clause:
            style_parts.append(accent_clause)
        style_block = " ".join(style_parts)

        sections = [
            task_line,
            stays_line,
            change_line,
            req_block,
            style_block,
            mood_line if include_mood else "",
            take_line,
            realism_line if include_realism else "Do not change any other elements of the image.",
        ]
        return "\n".join(s for s in sections if s)

    # Replicate Kontext starts at 3 items; Gemini allows up to 4
    start_items = 3 if provider.lower() == "replicate" else 4
    candidates = [
        (start_items, True, True),
        (2, True, True),
        (1, True, True),
        (1, False, True),
        (1, False, False),
    ]

    final_text = assemble(1, False, False)
    for items_n, keep_real, keep_mood in candidates:
        candidate = assemble(items_n, keep_real, keep_mood)
        final_text = candidate
        if _word_count(candidate) <= budget:
            if not keep_mood and mood_line:
                dropped.append("moods")
            break
    else:
        if mood_line:
            dropped.append("moods")

    return BuiltPrompt(
        text=final_text,
        applied=applied,
        dropped=dropped,
        words=_word_count(final_text),
        version=PROMPT_VERSION_DESIGN,
    )


_FULL_LAYOUT_KEYWORDS = (
    "redesign", "rearrange", "new layout", "full makeover",
    "completely change", "reorganize", "re-arrange", "overhaul",
)


def build_refine_prompt(
    provider: str,
    instruction: str | None,
    opts: DesignOptions | None = None,
    is_removal: bool = False,
    budget_tier: str | None = None,
    existing_items: list[str] | None = None,
    refine_mode: str | None = None,
) -> BuiltPrompt:
    clean_instr = sanitize_user_text(instruction)[:1200]
    applied: list[str] = []
    dropped: list[str] = []

    eff_mode = refine_mode or (getattr(opts, "refine_mode", None) if opts else None)
    is_full_layout = bool(
        eff_mode == "redesign"
        or (
            eff_mode is None
            and clean_instr
            and any(kw in clean_instr.lower() for kw in _FULL_LAYOUT_KEYWORDS)
        )
    )

    if is_removal and clean_instr:
        body = (
            f'Edit this room photo: "{clean_instr}". '
            "Remove every matching item completely (including smaller tabletop or corner ones if applicable) and naturally continue the floor, wall, and baseboard behind it. "
            "Keep everything else in the room, including walls, windows, lighting, and other furniture, unchanged. "
            "Do not add, remove, or restyle cushions, pillows, artwork, or other decor, and keep all lamps and ceiling lights at their exact current brightness and on/off state."
        )
        applied.append("Removal edit")
    elif clean_instr and is_full_layout:
        body = (
            f'Edit this room photo: "{clean_instr}". '
            "Preserve the room's walls, windows, doors, ceiling, and camera perspective, "
            "while freely rearranging and updating furniture and decor as requested."
        )
        applied.append("Full layout edit")
    elif clean_instr and eff_mode == "modify":
        body = (
            f'Edit this room photo: "{clean_instr}". '
            "Modify ONLY the specified existing item(s). "
            "Keep all other furniture, walls, windows, lighting direction, and camera angle unchanged. "
            "Do not add, remove, or restyle unrelated cushions, pillows, or artwork, and keep untouched lamps and ceiling lights at their exact current brightness and on/off state."
        )
        applied.append("Modify existing edit")
    elif clean_instr:
        body = (
            f'Edit this room photo: "{clean_instr}". '
            "Only add or remove the exact items requested. "
            "Keep all other existing furniture (including exact shape, size, position, and style—do not convert straight sofas into sectionals or alter tables), walls, windows, lighting direction, and camera angle unchanged. "
            "Do not add, remove, or restyle unrelated cushions, pillows, or artwork, and keep untouched lamps and ceiling lights at their exact current brightness and on/off state."
        )
        applied.append("Text edit")
    else:
        body = "Make a subtle clean refresh of textiles and decor while keeping all furniture and architecture unchanged."

    if existing_items and not is_full_layout:
        locked = [sanitize_user_text(x)[:60] for x in existing_items[:6] if sanitize_user_text(x)]
        if locked:
            body = (
                f"{body}\nSTRICT PRESERVATION — keep these existing pieces unchanged in shape, size, position, and style "
                f"unless explicitly targeted by the edit: {', '.join(locked)}."
            )
            applied.append("Existing furniture lock")

    if opts:
        extras = []
        if opts.must_have:
            extras.append(f"Must include: {', '.join(opts.must_have)}.")
            applied.append(f"Must have: {', '.join(opts.must_have)}")
        if opts.avoid:
            extras.append(f"Avoid: {', '.join(opts.avoid)}.")
            applied.append(f"Avoid: {', '.join(opts.avoid)}")
        if opts.colors:
            extras.append(f"Color preference: {', '.join(opts.colors)}.")
            applied.append(f"Colors: {', '.join(opts.colors)}")
        if budget_tier:
            extras.append(f"Budget tier: {budget_tier}.")
            applied.append(f"Budget: {budget_tier}")
        if opts.wall_color:
            extras.append(f'Paint the walls "{opts.wall_color}".')
            applied.append(f"Walls: {opts.wall_color}")
        if opts.lighting and opts.lighting != "keep":
            lp = LIGHTING_PHRASES.get(opts.lighting, "")
            if lp:
                extras.append(f"Lighting: {lp}.")
                applied.append(f"Lighting: {opts.lighting}")
        if opts.notes:
            extras.append(f'Note: "{opts.notes}".')
            applied.append("Notes")
        if extras:
            body = f"{body}\n{' '.join(extras)}"
    elif budget_tier:
        body = f"{body}\nBudget tier: {budget_tier}."
        applied.append(f"Budget: {budget_tier}")

    if is_full_layout:
        body += "\nLooks like a normal phone photo. Preserve room architecture, windows, and camera perspective."
    else:
        body += "\nLooks like a normal phone photo. Do not change any other elements of the image."
    return BuiltPrompt(
        text=body,
        applied=applied,
        dropped=dropped,
        words=_word_count(body),
        version=PROMPT_VERSION_REFINE,
    )
