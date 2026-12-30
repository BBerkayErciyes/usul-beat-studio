"""Frames of e2e/screenshots.spec.ts to one GIF: make-gif.py FRAMES TARGET. Needs Pillow."""

import json
import sys
from pathlib import Path

from PIL import Image

SIZE = (960, 600)
folder, target = Path(sys.argv[1]), Path(sys.argv[2])
steps = json.loads((folder / "steps.json").read_text())
images = [Image.open(folder / step["name"]).convert("RGB").resize(SIZE, Image.LANCZOS) for step in steps]
# One palette for all frames, so that a picture changes only where something moves.
sample = Image.new("RGB", (SIZE[0], SIZE[1] * 2))
sample.paste(images[0], (0, 0))
sample.paste(images[-1], (0, SIZE[1]))
# The line that moves covers few pixels, and its colour would be lost.
sample.paste((0x96, 0x18, 0x2B), (0, 0, 200, 200))
palette = sample.quantize(64, dither=Image.Dither.NONE)
flat = [image.quantize(palette=palette, dither=Image.Dither.NONE) for image in images]
durations = [step["ms"] for step in steps]
flat[0].save(
    target, save_all=True, append_images=flat[1:], duration=durations, loop=0, optimize=True, disposal=1
)
print(len(flat), "frames,", target.stat().st_size // 1024, "kB")
