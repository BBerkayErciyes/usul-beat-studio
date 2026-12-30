"""A part of the screen as a picture: grab-screen.py TARGET LEFT TOP RIGHT BOTTOM. Needs Pillow."""

import sys

from PIL import ImageGrab

ImageGrab.grab(tuple(int(value) for value in sys.argv[2:6])).save(sys.argv[1])
