# Paints tools/blender/textures/leafcard.png: a spray of leaves on a twig with a
# transparent background. furniture_pack.py scatters it over tree canopies as
# cut-out cards, which is what gives a tree a leafy edge instead of a lumpy ball.
#
#   python tools/blender/make_leafcard.py
import math, os, random
from PIL import Image, ImageDraw, ImageFilter

S = 2048  # painted large on a roomy canvas, then cropped to the spray and shrunk
OUT = 512
random.seed(23)
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

GREENS = [(58, 112, 44), (72, 132, 52), (48, 96, 40), (88, 146, 58), (64, 120, 46), (40, 84, 36)]


def leaf(cx, cy, angle, length, colour):
    """One pointed leaf from its stalk end (cx, cy), growing along `angle`."""
    width = length * random.uniform(0.36, 0.46)
    ux, uy = math.cos(angle), math.sin(angle)
    px, py = -uy, ux
    pts = []
    for i in range(13):
        t = i / 12
        w = math.sin(math.pi * t ** 0.8) * width / 2
        pts.append((cx + ux * length * t + px * w, cy + uy * length * t + py * w))
    for i in range(12, -1, -1):
        t = i / 12
        w = math.sin(math.pi * t ** 0.8) * width / 2
        pts.append((cx + ux * length * t - px * w, cy + uy * length * t - py * w))
    d.polygon(pts, fill=colour + (255,))
    # one half a little lighter, and a midrib: enough to read as a leaf
    light = tuple(min(255, int(c * 1.16)) for c in colour) + (255,)
    d.polygon(pts[:13] + [(cx + ux * length, cy + uy * length), (cx, cy)], fill=light)
    rib = tuple(min(255, int(c * 1.35)) for c in colour) + (255,)
    d.line([(cx, cy), (cx + ux * length * 0.96, cy + uy * length * 0.96)], fill=rib, width=3)


def twig(x0, y0, angle, length, depth=0):
    """A twig with leaves either side; it forks twice."""
    steps = 7
    x, y = x0, y0
    for i in range(steps):
        a = angle + random.uniform(-0.16, 0.16)
        nx, ny = x + math.cos(a) * length / steps, y + math.sin(a) * length / steps
        d.line([(x, y), (nx, ny)], fill=(70, 52, 34, 255), width=max(3, 9 - depth * 3))
        if i >= 1:
            for side in (-1, 1):
                la = a + side * random.uniform(0.6, 1.15)
                leaf(nx, ny, la, random.uniform(120, 190) * (1 - depth * 0.12), random.choice(GREENS))
        if depth < 2 and i in (2, 4):
            twig(nx, ny, a + (-1 if i == 2 else 1) * random.uniform(0.55, 0.9), length * 0.66, depth + 1)
        x, y = nx, ny
    leaf(x, y, angle, random.uniform(150, 200), random.choice(GREENS))


# Up the card from the bottom middle (image y runs down).
twig(S / 2, S * 0.8, -math.pi / 2, S * 0.36)
# A few loose leaves to fill the corners the twig misses.
for _ in range(34):
    x, y = random.uniform(S * 0.3, S * 0.7), random.uniform(S * 0.36, S * 0.7)
    leaf(x, y, random.uniform(0, math.tau), random.uniform(110, 170), random.choice(GREENS))

# Crop to what was painted and stretch it to fill the card, so no card is half empty.
x0, y0, x1, y1 = img.getbbox()
crop = img.crop((x0, y0, x1, y1)).resize((OUT - 12, OUT - 12), Image.LANCZOS)
small = Image.new('RGBA', (OUT, OUT), (0, 0, 0, 0))
small.paste(crop, (6, 6))
# Crisp cut-out: the app draws these with an alpha test, not blending.
r, g, b, a = small.split()
a = a.point(lambda v: 255 if v > 110 else 0)
# Bleed leaf colour into the transparent pixels so mipmaps do not pick up black fringes.
bleed = Image.new('RGB', small.size, (58, 108, 44))
base = Image.composite(small.convert('RGB'), bleed, a)
out = Image.merge('RGBA', (*base.split(), a))
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'textures', 'leafcard.png')
out.save(path, optimize=True)
print(path, out.size, os.path.getsize(path) // 1024, 'KB', 'cover', round(a.histogram()[255] / (a.width * a.height), 2))
