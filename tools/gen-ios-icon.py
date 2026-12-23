"""Make the iOS App Store / home-screen icon from resources/icon-source.png.

    python tools/gen-ios-icon.py

The source is the Play artwork: a blue rounded square on a white page. iOS
wants one opaque 1024x1024 square and rounds the corners itself, so this crops
to the blue square, paints its white rounded-off corners blue (flood fill from
each corner, so the white glyph inside is never touched) and writes
ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png without alpha.
"""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent.parent
src = Image.open(root / 'resources' / 'icon-source.png').convert('RGB')
w, h = src.size
px = src.load()

def is_blue(p):
    r, g, b = p
    return b > 180 and r < 90 and b - r > 120

xs, ys = [], []
for y in range(0, h, 2):
    for x in range(0, w, 2):
        if is_blue(px[x, y]):
            xs.append(x); ys.append(y)
box = (min(xs), min(ys), max(xs) + 1, max(ys) + 1)
sq = src.crop(box)
sw, sh = sq.size
# The flat brand blue: a strip near the top, away from the glyph.
samples = [sq.getpixel((x, int(sh * 0.08))) for x in range(int(sw * 0.3), int(sw * 0.7), 3)]
blue = tuple(sorted(c[i] for c in samples)[len(samples) // 2] for i in range(3))
for corner in [(0, 0), (sw - 1, 0), (0, sh - 1), (sw - 1, sh - 1)]:
    ImageDraw.floodfill(sq, corner, blue, thresh=120)
out = sq.resize((1024, 1024), Image.LANCZOS)
dest = root / 'ios' / 'App' / 'App' / 'Assets.xcassets' / 'AppIcon.appiconset' / 'AppIcon-512@2x.png'
out.save(dest, optimize=True)
print('icon', box, 'blue #%02x%02x%02x' % blue, '->', dest.relative_to(root))

# Launch screen: the icon, rounded like on the home screen, centred on the
# app's light background (capacitor.config.ts SplashScreen.backgroundColor).
bg = (0xf6, 0xf5, 0xf2)
size, icon_px = 2732, 420
splash = Image.new('RGB', (size, size), bg)
icon = out.resize((icon_px, icon_px), Image.LANCZOS)
mask = Image.new('L', (icon_px * 4, icon_px * 4), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, icon_px * 4 - 1, icon_px * 4 - 1), radius=int(icon_px * 4 * 0.2237), fill=255)
mask = mask.resize((icon_px, icon_px), Image.LANCZOS)
splash.paste(icon, ((size - icon_px) // 2, (size - icon_px) // 2), mask)
sdir = root / 'ios' / 'App' / 'App' / 'Assets.xcassets' / 'Splash.imageset'
for name in ('splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'):
    splash.save(sdir / name, optimize=True)
print('splash ->', sdir.relative_to(root))
