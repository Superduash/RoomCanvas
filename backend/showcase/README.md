# Showcase Mode Sample Assets (`FT-06`)

Place pre-made sample room outputs here so Showcase Mode can serve instant, zero-cost demo designs when `SHOWCASE_MODE=true` or when a user uploads one of the built-in sample rooms:

```
backend/showcase/
  manifest.json
  living_room/
    scandinavian.jpg
    japandi.jpg
    modern_minimalist.jpg
    ...
  bedroom/
    ...
  dining_room/
    ...
```

`manifest.json` maps the cleaned SHA-256 `image_hash` of each sample photo to its folder name:
```json
{
  "hashes": {
    "<sha256_of_living_room_sample>": "living_room"
  }
}
```
