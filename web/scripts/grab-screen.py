"""A part of the screen as a picture: grab-screen.py TARGET LEFT TOP RIGHT BOTTOM [BEFORE]. Needs Pillow.

Fails when the picture is empty, or the same as BEFORE.
"""

import sys

from PIL import Image, ImageChops, ImageGrab

picture = ImageGrab.grab(tuple(int(value) for value in sys.argv[2:6])).convert("RGB")
picture.save(sys.argv[1])
if len(picture.getcolors(maxcolors=1 << 24)) < 20:
    sys.exit("The picture is empty.")
if len(sys.argv) > 6 and not ImageChops.difference(picture, Image.open(sys.argv[6]).convert("RGB")).getbbox():
    sys.exit("Nothing has changed on the screen.")
