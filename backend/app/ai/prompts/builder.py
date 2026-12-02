"""
Prompt Builder v2 (PR-01..PR-04, PR-08, PR-10, PR-11).
Builds short, direct, budgeted prompts in code with an applied/dropped report.
Never drops user requirements and never uses 'photorealistic'/'render' slop.
"""
import re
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
    "cloudflare": 260,
}

# Workers AI FLUX.2 [klein] reads natural-language prose well; keep well under its prompt length cap.
CF_MAX_CHARS = 1900

# Complete furnishing set per room type: (match keywords, phrase, is_large_furniture).
# Used to fill in what a finished room needs beyond the style's signature pieces.
ROOM_ESSENTIALS: dict[str, list[tuple[tuple[str, ...], str, bool]]] = {
    "living_room": [
        (("sofa", "couch"), "a comfortable sofa", True),
        (("coffee table",), "a coffee table", True),
        (("armchair", "accent chair", "lounge chair"), "an accent armchair", True),
        (("rug",), "a large area rug anchoring the seating", False),
        (("side table",), "a side table with a table lamp", True),
        (("console", "media", "tv"), "a low media console", True),
        (("floor lamp",), "a floor lamp", False),
        (("curtain", "drape"), "full-length curtains on the windows", False),
        (("wall art", "artwork", "canvas", "print"), "framed wall art", False),
        (("plant", "olive tree", "ficus"), "potted indoor plants", False),
        (("cushion", "pillow", "throw"), "throw cushions and a soft throw", False),
        (("bookshelf", "bookcase", "shelf", "shelving"), "a bookshelf styled with books and decor", True),
    ],
    "bedroom": [
        (("bed",), "a bed with a headboard", True),
        (("bedding", "duvet", "linen"), "layered bedding with pillows and a throw", False),
        (("nightstand", "bedside table"), "two nightstands", True),
        (("bedside lamp", "table lamp", "sconce"), "bedside lamps", False),
        (("rug", "carpet"), "a soft rug beside the bed", False),
        (("dresser", "wardrobe", "chest"), "a dresser with a mirror above it", True),
        (("curtain", "drape"), "full-length curtains on the windows", False),
        (("wall art", "artwork", "print"), "framed art above the headboard", False),
        (("bench", "armchair", "accent chair"), "an accent chair or bed-end bench", True),
        (("plant",), "a potted plant", False),
    ],
    "dining_room": [
        (("dining table",), "a dining table", True),
        (("chair",), "a full set of matching dining chairs", True),
        (("pendant", "chandelier"), "a statement pendant light above the table", False),
        (("sideboard", "buffet", "credenza"), "a sideboard against the wall", True),
        (("rug", "carpet"), "a rug under the table", False),
        (("centerpiece", "centrepiece", "vase", "tableware"), "a centrepiece with fresh flowers", False),
        (("wall art", "artwork", "mirror"), "framed wall art or a large mirror", False),
        (("curtain", "drape"), "curtains on the windows", False),
        (("plant",), "a potted plant in the corner", False),
    ],
    "kitchen": [
        (("stool",), "counter stools", True),
        (("pendant",), "pendant lights over the counter", False),
        (("bowl", "cutting board", "tableware"), "a fruit bowl and wooden boards on the counter", False),
        (("herb", "plant", "greenery"), "potted herbs and greenery", False),
        (("runner", "rug"), "a washable runner rug", False),
        (("cookbook", "ceramic", "vase"), "cookbooks and ceramic jars styled on the counter", False),
    ],
    "home_office": [
        (("desk",), "a spacious work desk", True),
        (("chair",), "an ergonomic desk chair", True),
        (("desk lamp", "task lamp"), "a desk lamp", False),
        (("shelf", "bookcase", "cabinet", "storage"), "a bookshelf or wall shelves with storage", True),
        (("rug",), "an area rug", False),
        (("plant", "ficus"), "potted plants", False),
        (("wall art", "artwork", "print", "pinboard"), "framed wall art", False),
        (("curtain", "blind"), "curtains on the windows", False),
        (("armchair", "reading"), "a reading armchair with a floor lamp", True),
    ],
    "kids_room": [
        (("bed",), "a single bed with colourful bedding", True),
        (("desk",), "a small study desk and chair", True),
        (("storage", "basket", "shelf"), "a low shelf with toy storage baskets", True),
        (("rug",), "a soft play rug", False),
        (("lamp", "light"), "a playful lamp", False),
        (("curtain",), "bright curtains on the windows", False),
        (("wall art", "print", "decal"), "playful framed prints", False),
    ],
    "entryway": [
        (("console",), "a slim console table", True),
        (("mirror",), "a large wall mirror", False),
        (("bench",), "a bench with storage underneath", True),
        (("hook", "coat rack"), "wall hooks or a coat rack", False),
        (("runner", "rug"), "a runner rug", False),
        (("lamp", "light"), "a table lamp on the console", False),
        (("plant", "vase"), "a potted plant and a vase", False),
    ],
    "_default": [
        (("sofa", "seating", "chair"), "comfortable seating", True),
        (("table",), "a table", True),
        (("rug",), "an area rug", False),
        (("lamp", "light"), "warm lamps", False),
        (("storage", "shelf", "cabinet"), "a storage unit or shelving", True),
        (("curtain",), "curtains on the windows", False),
        (("wall art", "artwork", "print"), "framed wall art", False),
        (("plant",), "potted plants", False),
    ],
}

CF_CHANGE_LEVEL_TEXT = {
    "light": "Keep the existing large furniture in place and restyle it with new fabrics, a new rug, curtains, lighting, and decor.",
    "balanced": "Clear away clutter and replace the loose furniture with new pieces in this style, keeping a sensible layout with clear walkways.",
    "full": "Remove all existing loose furniture and clutter, then furnish the room from scratch with a fresh, well-planned layout.",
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


def _normalize_room_type(raw: str | None) -> str | None:
    if not raw:
        return None
    low = str(raw).lower().replace("_", " ")
    for keys, rt in (
        (("living", "lounge", "family", "drawing", "hall"), "living_room"),
        (("kid", "nursery", "child"), "kids_room"),
        (("bed",), "bedroom"),
        (("dining",), "dining_room"),
        (("kitchen",), "kitchen"),
        (("office", "study", "work"), "home_office"),
        (("entry", "foyer"), "entryway"),
    ):
        if any(k in low for k in keys):
            return rt
    return None


def _mentions(text: str, keywords: tuple[str, ...]) -> bool:
    """Whole-word match (plural tolerant) so 'bed' doesn't match 'bedding' or 'bedside'."""
    low = text.lower()
    return any(re.search(rf"\b{re.escape(k)}(s|es)?\b", low) for k in keywords)


def _scan_recommended_items(scan: dict | None, limit: int = 6) -> list[str]:
    """Items the room analysis says to add/replace, so the image matches the shopping list."""
    if not isinstance(scan, dict):
        return []
    out: list[str] = []
    for obj in scan.get("movable_objects") or []:
        if not isinstance(obj, dict):
            continue
        if obj.get("purchase_status") not in ("new_purchase", "optional_upgrade"):
            continue
        name = sanitize_user_text(str(obj.get("item") or ""))[:40].strip()
        if name and name.lower() not in (o.lower() for o in out):
            out.append(name.lower())
        if len(out) >= limit:
            break
    return out


def _build_flux2_design_prompt(
    opts: DesignOptions,
    style_id: str,
    scan: dict | None,
    take: int,
) -> BuiltPrompt:
    """
    Prompt for Cloudflare Workers AI FLUX.2 [klein] 4B image editing.
    FLUX.2 follows descriptive, positive prose with the most important content first,
    so the prompt names the full furnishing list explicitly instead of telling the
    model to leave the image unchanged (which yields a near-empty, minimal edit).
    """
    budget = PROVIDER_WORD_BUDGETS["cloudflare"]
    applied: list[str] = []
    dropped: list[str] = []
    scan = scan if isinstance(scan, dict) else {}

    room_type = opts.room_type or _normalize_room_type(scan.get("room_type"))
    room_label = (room_type or "room").replace("_", " ")
    if room_type == "other":
        room_label = "room"

    eff_style_id = opts.style_id or style_id
    has_style_pack = eff_style_id in STYLES
    style = STYLES.get(eff_style_id or "", {})

    # ── Style identity ──
    if opts.style_text and not opts.style_id:
        style_name = opts.style_text
    elif has_style_pack:
        style_name = style["name"]
    else:
        style_name = "cohesive contemporary"  # auto / personal: no fixed style
    applied.append(f"Style: {style_name}")

    if has_style_pack:
        rooms = style.get("rooms", {})
        style_items = list(rooms.get(room_type or "_default") or rooms.get("_default", []))
        palette = [p["name"] for p in style.get("palette", [])][:4]
        materials = list(style.get("materials", []))[:4]
        tagline = style.get("tagline", "")
    else:
        style_items = []
        palette = [str(p.get("name")) for p in (scan.get("color_palette") or []) if isinstance(p, dict) and p.get("name")][:3]
        materials = []
        tagline = ""

    # ── Furnishing list: user must-haves > style signature pieces > analysis picks > room essentials ──
    avoid_low = [a.lower() for a in opts.avoid]
    remove_low = [r.lower() for r in opts.remove_items]

    def blocked(phrase: str) -> bool:
        low = phrase.lower()
        return any(a in low or low in a for a in avoid_low + remove_low)

    core_items: list[str] = []  # never trimmed
    for m in opts.must_have:
        core_items.append(m)
    if opts.must_have:
        applied.append(f"Must have: {', '.join(opts.must_have)}")

    light = opts.change_level == "light"
    essentials = ROOM_ESSENTIALS.get(room_type or "", ROOM_ESSENTIALS["_default"])
    large_keywords = tuple(k for keys, _p, is_large in essentials if is_large for k in keys)
    optional_items: list[str] = []
    for it in style_items:
        if light and _mentions(it, large_keywords):
            continue  # light restyle keeps the existing large furniture
        if not blocked(it) and not any(it.lower() == c.lower() for c in core_items):
            optional_items.append(it)
    for it in _scan_recommended_items(scan):
        if blocked(it) or any(it in x.lower() or x.lower() in it for x in core_items + optional_items):
            continue
        optional_items.append(it)

    for keywords, phrase, is_large in essentials:
        if light and is_large:
            continue
        if any(_mentions(x, keywords) for x in core_items + optional_items):
            continue
        if blocked(phrase) or any(_mentions(a, keywords) for a in avoid_low):
            continue
        optional_items.append(phrase)
    applied.append(f"Change level: {opts.change_level}")

    # ── Fixed sentences ──
    if light:
        task_line = f"Restyle this {room_label} photo into a finished, beautifully decorated {style_name} {room_label}."
    else:
        task_line = f"Redesign this {room_label} photo into a fully furnished, professionally styled {style_name} {room_label}."
    keep_line = (
        "Keep the exact same walls, floor, ceiling, windows, doors, built-in fixtures, camera angle, "
        "perspective, and natural light direction."
    )
    change_line = CF_CHANGE_LEVEL_TEXT.get(opts.change_level, CF_CHANGE_LEVEL_TEXT["balanced"])
    if str(scan.get("space_occupancy") or "") == "mostly_empty" and not light:
        change_line += " The room is currently empty or sparse, so fill it completely so it looks lived-in and complete."
    if opts.keep_items:
        change_line += f" Keep these existing items exactly as they are: {', '.join(opts.keep_items)}."
        applied.append(f"Keep: {', '.join(opts.keep_items)}")
    if opts.remove_items:
        change_line += f" Remove {', '.join(opts.remove_items)} and continue the floor and wall naturally behind them."
        applied.append(f"Remove: {', '.join(opts.remove_items)}")

    req_parts: list[str] = []
    if opts.colors:
        req_parts.append(f"Use a colour scheme of {', '.join(opts.colors)}.")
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
        req_parts.append(
            f"The room is about {opts.room_width_ft:g} by {opts.room_length_ft:g} feet; scale every piece realistically to fit."
        )
        applied.append(f"Size: {opts.room_width_ft:g}x{opts.room_length_ft:g} ft")
    if opts.household:
        hh = [HOUSEHOLD_PHRASES[h] for h in opts.household if h in HOUSEHOLD_PHRASES]
        if hh:
            req_parts.append(f"Practical needs: {'; '.join(hh)}.")
            applied.append(f"Household: {', '.join(opts.household)}")
    if opts.notes:
        req_parts.append(f'Most important request from the owner: "{opts.notes}".')
        applied.append("Notes")
    if opts.avoid:
        req_parts.append(f"Leave out {', '.join(opts.avoid)}.")
        applied.append(f"Avoid: {', '.join(opts.avoid)}")
    req_block = " ".join(req_parts)

    accent_line = ""
    if opts.accent_style_id and not opts.style_text and opts.accent_style_id in STYLES:
        acc = STYLES[opts.accent_style_id]
        acc_items = list(acc.get("rooms", {}).get(room_type or "_default") or acc.get("rooms", {}).get("_default", []))[:2]
        accent_line = f"Blend in subtle {acc['name']} accents such as {', '.join(acc_items)}."
        applied.append(f"Accent style: {acc['name']}")

    mood_list = [MOOD_PHRASES[m] for m in opts.moods if m in MOOD_PHRASES]
    mood_line = f"The overall mood is {', '.join(mood_list)}." if mood_list else ""
    if opts.moods:
        applied.append(f"Moods: {', '.join(opts.moods)}")

    take_line = (
        f"Variation {take}: use a different furniture arrangement and different accent pieces from earlier versions."
        if take > 1 else ""
    )
    finish_line = (
        "Every piece is complete, correctly scaled, standing on the floor with soft contact shadows. "
        "Realistic fabric, wood, and metal textures, sharp detail, like a real interior photo taken with a phone from the same spot."
    )

    def assemble(n_items: int, with_materials: bool, with_mood: bool) -> str:
        items = core_items + optional_items[:n_items]
        furnish_line = f"Furnish it with {', '.join(items)}." if items else ""
        style_bits = []
        if with_materials and tagline:
            style_bits.append(tagline)
        if with_materials and materials:
            style_bits.append(f"Materials: {', '.join(materials)}.")
        if palette and not opts.colors:
            style_bits.append(f"Colour palette: {', '.join(palette)}.")
        sections = [
            task_line,
            keep_line,
            change_line,
            furnish_line,
            req_block,
            " ".join(style_bits),
            accent_line,
            mood_line if with_mood else "",
            take_line,
            finish_line,
        ]
        return " ".join(s for s in sections if s)

    def fits(text: str) -> bool:
        return _word_count(text) <= budget and len(text) <= CF_MAX_CHARS

    n_total = len(optional_items)
    text = assemble(n_total, True, True)
    n = n_total
    while not fits(text) and n > 4:
        n -= 1
        text = assemble(n, True, True)
    with_mood, with_materials = True, True
    if not fits(text) and mood_line:
        with_mood = False
        dropped.append("moods")
        text = assemble(n, True, False)
    if not fits(text):
        with_materials = False
        dropped.append("materials")
        text = assemble(n, False, with_mood)
    while not fits(text) and n > 0:
        n -= 1
        text = assemble(n, with_materials, with_mood)
    if n < n_total:
        dropped.append(f"{n_total - n} optional furnishing item(s)")
    applied.append(f"Furnishings: {len(core_items) + n} items")

    return BuiltPrompt(
        text=text,
        applied=applied,
        dropped=dropped,
        words=_word_count(text),
        version=PROMPT_VERSION_DESIGN,
    )


def build_design_prompt(
    provider: str,
    opts: DesignOptions,
    style_id: str,
    scan: dict | None = None,
    take: int = 1,
) -> BuiltPrompt:
    if provider.lower() == "cloudflare":
        return _build_flux2_design_prompt(opts, style_id, scan, take)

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

    stays_line = "Keep the exact walls, ceiling, floor lines, windows, doors, camera angle, and natural light direction unchanged."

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

    # Build with progressive trimming to fit provider word budget
    def assemble(item_count: int, include_realism: bool, include_mood: bool) -> str:
        chosen_items = style_items[:item_count]
        style_parts = []
        if chosen_items:
            style_parts.append(f"Key pieces: {', '.join(chosen_items)}.")
        if style_palette and item_count >= 2:
            style_parts.append(f"Palette: {', '.join(style_palette[:3])}.")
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

    # Replicate Kontext starts compact; Gemini allows fuller detail
    start_items = 2 if provider.lower() == "replicate" else 3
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


def build_refine_prompt(
    provider: str,
    instruction: str | None,
    opts: DesignOptions | None = None,
    is_removal: bool = False,
) -> BuiltPrompt:
    clean_instr = sanitize_user_text(instruction)[:300]
    applied: list[str] = []
    dropped: list[str] = []

    if is_removal and clean_instr:
        body = (
            f'Edit this room photo: "{clean_instr}". '
            "Remove that item completely and naturally continue the floor, wall, and baseboard behind it. "
            "Keep everything else in the room, including walls, windows, lighting, and other furniture, unchanged."
        )
        applied.append("Removal edit")
    elif clean_instr:
        body = (
            f'Edit this room photo with one change: "{clean_instr}". '
            "Keep all other furniture, walls, windows, lighting direction, and camera angle exactly as they are."
        )
        applied.append("Text edit")
    else:
        body = "Make a subtle clean refresh of textiles and decor while keeping all furniture and architecture unchanged."

    if provider.lower() == "cloudflare":
        # FLUX.2 klein (512px reference) drifts on geometry unless the fixed structure is spelled out.
        body += (
            " Keep the exact same room structure: identical wall positions, floor, ceiling, windows, doors, "
            "built-in fixtures, camera position, framing, and perspective, and keep every unmentioned piece of "
            "furniture and decor in the same place with the same shape, colour, and material."
        )

    if opts:
        extras = []
        if opts.must_have:
            # Idempotent wording: the editor re-sends previous options, so never stack duplicates.
            extras.append(f"Make sure the room includes {', '.join(opts.must_have)} (add only if not already present).")
            applied.append(f"Must have: {', '.join(opts.must_have)}")
        if opts.colors:
            extras.append(f"Use {', '.join(opts.colors)} as the accent colour.")
            applied.append(f"Colours: {', '.join(opts.colors)}")
        if opts.avoid:
            extras.append(f"Do not add {', '.join(opts.avoid)}.")
            applied.append(f"Avoid: {', '.join(opts.avoid)}")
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

    body += "\nLooks like a normal phone photo. Do not change any other elements of the image."
    return BuiltPrompt(
        text=body,
        applied=applied,
        dropped=dropped,
        words=_word_count(body),
        version=PROMPT_VERSION_REFINE,
    )
