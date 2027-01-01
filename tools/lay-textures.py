"""Lays boards, tiles and carpets for public/textures from flat pictures of the bare material.

The material pictures (oak, glaze, marble, wool ...) were made for HomeDesigner with an image model
(1 January 2027) and are not in the repo. This script cuts pieces out of them and lays them at true size,
with their joints, so that every result repeats without a seam.

    python tools/lay-textures.py <folder with the material pictures> <output folder> [name ...]
"""
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC, OUT, ONLY = sys.argv[1], sys.argv[2], sys.argv[3:]
S, SS = 768, 2  # pixels of the result, supersampling
N = S * SS
_cache = {}

def blur(a, radius):
    """A very soft blur of one channel, mirrored at the edges (worked out small, because only slow changes are left)."""
    f = 8; h, w = a.shape; pad = int(radius * 2.5) // f * f; b = np.pad(a, pad, mode='symmetric')
    small = np.asarray(Image.fromarray(b).resize((b.shape[1] // f, b.shape[0] // f), Image.BOX)); r = radius / f
    k = np.exp(-.5 * (np.arange(-int(3 * r), int(3 * r) + 1) / r) ** 2); k /= k.sum()
    for axis in (0, 1): small = np.apply_along_axis(lambda v: np.convolve(np.pad(v, len(k) // 2, mode='edge'), k, 'valid'), axis, small)
    return np.asarray(Image.fromarray(small.astype(np.float32)).resize((b.shape[1], b.shape[0]), Image.BICUBIC))[pad:pad + h, pad:pad + w]

def parts(mask, step=4):
    """Numbers the separate shapes of a mask. Shapes closer than about ten pixels count as one."""
    wide = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(15)); h, w = mask.shape
    m = np.asarray(wide.resize((w // step, h // step), Image.BOX)) > 0; lab = np.zeros(m.shape, np.int32); n = 0
    for y0, x0 in zip(*np.nonzero(m)):
        if lab[y0, x0]: continue
        n += 1; todo = [(y0, x0)]; lab[y0, x0] = n
        while todo:
            y, x = todo.pop()
            for q in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= q[0] < m.shape[0] and 0 <= q[1] < m.shape[1] and m[q] and not lab[q]: lab[q] = n; todo.append(q)
    return np.kron(lab, np.ones((step, step), np.int32)), n

def solid(alpha):
    """The shape with everything it encloses, one pixel in from its edge (so that white petals stay white)."""
    im = Image.fromarray(np.pad((alpha > .5).astype(np.uint8) * 255, 2)).copy(); ImageDraw.floodfill(im, (0, 0), 128)
    return (np.asarray(im.point(lambda v: 0 if v == 128 else 255).filter(ImageFilter.MinFilter(5))) > 0)[2:-2, 2:-2]

def mat(name, even=0.75):
    """A material picture, 0..1, with most of its slow light and dark taken out."""
    if name not in _cache:
        a = np.asarray(Image.open(f'{SRC}/{name}.png').convert('RGB'), np.float32) / 255
        slow = np.stack([blur(a[..., c], 130) for c in range(3)], -1)
        _cache[name] = np.clip(a - even * (slow - a.mean((0, 1))), 0, 1)
    return _cache[name]

def tint(a, rgb, power=1.0, keep=0.0):
    """The material in another colour: its light and dark stay. `keep`: how much of its own colour."""
    lum = a @ np.array([.299, .587, .114], np.float32)
    rel = (lum / lum.mean()) ** power
    t = np.array([int(rgb[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255
    return np.clip((1 - keep) * rel[..., None] * t + keep * a, 0, 1)

def rnd(seed, *ids):
    """An even random number 0..1 for every piece, the same for the same piece."""
    h = np.full(np.broadcast(*ids).shape if len(ids) > 1 else np.shape(ids[0]), seed * 7919 + 17, np.int64)
    for i in ids:
        h = (h * 1000003 ^ np.asarray(i, np.int64) * 2654435761) & 0xFFFFFFFF
        h = (h ^ (h >> 15)) * 2246822519 & 0xFFFFFFFF
        h ^= h >> 13
    return (h % 1000003) / 1000003.0

def take(a, x, y):
    """Material at pixel places x, y, mirrored past its edges."""
    h, w = a.shape[:2]
    c = [(x % (2 * w)), (y % (2 * h))]
    xx = np.where(c[0] >= w, 2 * w - 1 - c[0], c[0]); yy = np.where(c[1] >= h, 2 * h - 1 - c[1], c[1])
    xx, yy = np.clip(xx, 0, w - 1.001), np.clip(yy, 0, h - 1.001); i, j = xx.astype(np.int32), yy.astype(np.int32)
    fx, fy = (xx - i)[..., None], (yy - j)[..., None]
    return (a[j, i] * (1 - fx) + a[j, i + 1] * fx) * (1 - fy) + (a[j + 1, i] * (1 - fx) + a[j + 1, i + 1] * fx) * fy

def grid(cm):
    p = (np.arange(N) + .5) / N * cm
    return np.meshgrid(p, p)

def lay(a, seed, across, along, edge, ids, px=(14, 6), tone=.10, joint=.12, grout='#3a2c20', soft=.10, warm=.02, far=None):
    """Pieces: `across`/`along` are centimetres inside each piece, `edge` the centimetres to its nearest edge,
    `ids` tell the pieces apart; `px` is how many pixels of the material make a centimetre."""
    h, w = a.shape[:2]
    r = [rnd(seed + k, *ids) for k in range(6)]
    sx, sy = np.where(r[2] < .5, -1, 1), np.where(r[3] < .5, -1, 1)
    def place(v, turn, k, size, pick):  # inside the picture where the piece fits, so that nothing is mirrored within it
        mid, half = (v.max() + v.min()) / 2, (v.max() - v.min()) / 2 * k
        return turn * (v - mid) * k + (half + pick * (size - 1 - 2 * half) if 2 * half < size else pick * size * 2)
    c = take(a, place(across, sx, px[0], w, r[0]), place(along, sy, px[1], h, r[1]))
    c = c * (1 + tone * (2 * r[4] - 1))[..., None]
    c = c * (1 + np.stack([warm * (2 * r[5] - 1), 0 * r[5], -warm * (2 * r[5] - 1)], -1))
    if soft: c = c * (1 - .28 * np.exp(-np.maximum(edge - joint, 0) / soft))[..., None]
    g = np.array([int(grout[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255
    grain = 1 + .10 * (rnd(seed + 9, *[np.floor(v * 18) for v in far]) - .5) if far else 1
    k = np.clip((edge - joint) / (.02 + .6 * joint) + .5, 0, 1)[..., None]
    return np.clip(c * k + (g * (np.asarray(grain)[..., None] if far else 1)) * (1 - k), 0, 1)

# ------------------------------------------------------------------ the patterns
def boards(a, seed, cm, width, length, **k):
    """Long boards running down the picture, ends staggered."""
    x, y = grid(cm); col = np.floor(x / width); cols = round(cm / width); rows = round(cm / length)
    off = rnd(seed + 50, col % cols) * length; t = (y + off) % cm; row = np.floor(t / length) % rows
    u, v = x - col * width, t % length
    return lay(a, seed, u - width / 2, v, np.minimum.reduce([u, width - u, v, length - v]), (col % cols, row), **k)

def herringbone(a, seed, width, n, m=2, **k):
    """Herringbone with its points along the picture. n: length over width. Returns (picture, cm)."""
    M = n * m; cm = M * 2 ** .5 * width; p, q = grid(cm)
    x, y = (p + q) / 2 ** .5 / width, (p - q) / 2 ** .5 / width
    i, j = np.floor(x), np.floor(y); kk = (i - j) % (2 * n); flat = kk < n
    i0, j0 = np.where(flat, i - kk, i), np.where(flat, j, j - (2 * n - 1 - kk))
    u = np.where(flat, y - j0, x - i0) * width; v = np.where(flat, x - i0, y - j0) * width
    e = np.minimum.reduce([u, width - u, v, n * width - v])
    return lay(a, seed, u - width / 2, v, e, (flat * 1, (i0 + j0) % (2 * M), (i0 - j0) % (2 * M)), **k), cm

def chevron(a, seed, cols, colw, width, **k):
    """Chevron at 45 degrees; `width` is the board measured down the column. Returns (picture, cm)."""
    cm = cols * colw; x, y = grid(cm); c = np.floor(x / colw); lx = x - c * colw; up = c % 2 == 0
    t = y + np.where(up, lx, colw - lx); rows = round(cm / width); b = np.floor(t / width) ; u = (t - b * width) / 2 ** .5
    along = lx * 2 ** .5; w = width / 2 ** .5
    return lay(a, seed, u - w / 2, np.where(up, along, -along), np.minimum.reduce([u, w - u, lx, colw - lx]), (c, b % rows), **k), cm

def bricks(a, seed, cm, tw, th, shift=0.0, **k):
    """Rectangular tiles tw x th; `shift` moves every other row by that share of a tile."""
    x, y = grid(cm); row = np.floor(y / th); xx = (x + (row % 2) * shift * tw) % cm; col = np.floor(xx / tw)
    u, v = xx - col * tw, y - row * th
    return lay(a, seed, u, v, np.minimum.reduce([u, tw - u, v, th - v]), (col, row), far=(x, y), **k)

def checker(a, b, seed, cm, t, **k):
    x, y = grid(cm); i, j = np.floor(x / t), np.floor(y / t); u, v = x - i * t, y - j * t
    e = np.minimum.reduce([u, t - u, v, t - v]); A, B = (lay(m, seed + n, u, v, e, (i, j), far=(x, y), **k) for n, m in enumerate((a, b)))
    return np.where(((i + j) % 2 == 0)[..., None], A, B)

def hexes(a, seed, w, nx, **k):
    """Hexagons w wide (flat side to flat side); the height is squeezed a hair so that whole rows fit. Returns (picture, cm)."""
    cm = nx * w; row = w * 3 ** .5 / 2; ny = 2 * round(cm / row / 2); x, y = grid(cm); y = y * (ny * row / cm); best = None
    for dj in (-1, 0, 1):
        j = np.floor(y / row) + dj; i = np.round(x / w - (j % 2) / 2); cx, cy = (i + (j % 2) / 2) * w, j * row
        dx, dy = x - cx, y - cy; d = np.maximum.reduce([abs(dx), abs(dx / 2 + dy * 3 ** .5 / 2), abs(dx / 2 - dy * 3 ** .5 / 2)])
        cur = (d, dx, dy, i % nx, j % ny)
        best = cur if best is None else tuple(np.where(d < best[0], c, o) for c, o in zip(cur, best))
    d, dx, dy, i, j = best
    return lay(a, seed, dx, dy, w / 2 - d, (i, j), far=(x, y), **k), cm

def scales(a, seed, w, nx, **k):
    """Fish scales: round-ended tiles in rows, every row over the one below. Returns (picture, cm)."""
    cm = nx * w; rh = w / 2; x, y = grid(cm); found = []
    for j in (np.floor(y / rh), np.floor(y / rh) + 1):  # the row that lies on top, and the one that shows between its round ends
        i = np.floor(x / w - (j % 2) / 2); found.append((x - (i + .5 + (j % 2) / 2) * w, y - j * rh, i % nx, j % (2 * nx)))
    gap = w / 2 - np.hypot(found[0][0], found[0][1]); dx, dy, i, j = (np.where(gap > 0, t, u) for t, u in zip(*found))
    return lay(a, seed, dx, dy, abs(gap), (i, j), far=(x, y), **k), cm

def seamless(a, part=.16, take_share=1.0):
    """A square of an even material whose edges fade into each other."""
    h, w = a.shape[:2]; n = int(h * take_share / (1 + part)); o = int(n * part)
    def fold(b):  # over the first axis
        t = np.linspace(0, 1, o)[:, None, None]; s = np.sin(t * np.pi / 2); c = np.cos(t * np.pi / 2); m = b.mean((0, 1))
        head = (b[:o] - m) * s + (b[n:n + o] - m) * c + m  # keeps the contrast where the two lie over each other
        return np.concatenate([head, b[o:n]])
    b = fold(a[:n + o, (w - n - o) // 2:][:, :n + o]); b = fold(b.transpose(1, 0, 2)).transpose(1, 0, 2)
    return np.clip(b, 0, 1)

def encaustic(name, seed, cm=20, n=4, grout='#b9b2a6'):
    """A patterned tile, made the same on all four sides from its own quarter, laid n x n."""
    a = np.asarray(Image.open(f'{SRC}/{name}.png').convert('RGB'), np.float32) / 255
    h = a.shape[0] // 2; cut = int(a.shape[0] * .012); q = a[cut:h, cut:h]; q = (q + q.transpose(1, 0, 2)) / 2 if name != 'enc_leaf' else q
    t = np.concatenate([q, q[:, ::-1]], 1); t = np.concatenate([t, t[::-1]], 0); px = t.shape[0]
    x, y = grid(cm * n); i, j = np.floor(x / cm), np.floor(y / cm); u, v = x - i * cm, y - j * cm
    c = take(t, u / cm * px, v / cm * px) * (1 + .07 * (2 * rnd(seed, i, j) - 1))[..., None]
    wear = take(mat('lime'), x / cm / n * 700, y / cm / n * 700).mean(-1, keepdims=True); c = c * (wear / wear.mean()) ** .35
    e = np.minimum.reduce([u, cm - u, v, cm - v]); g = np.array([int(grout[k:k + 2], 16) for k in (1, 3, 5)]) / 255
    k = np.clip((e - .09) / .08 + .5, 0, 1)[..., None]
    return np.clip(c * k + g * (1 - k), 0, 1)

def scatter(name, seed, back, count, size, turn, limit=.09, gap=.92, enclosed=False):
    """A wallpaper: the separate motifs of a sheet spread over a plain ground, wrapping round the edges."""
    a = Image.open(f'{SRC}/{name}.png').convert('RGB'); v = np.asarray(a, np.float32) / 255; g = v[:12].reshape(-1, 3).mean(0)
    far = np.abs(v - g).max(-1); lab, k = parts(far > limit); cut = []
    for z in range(1, k + 1):
        ys, xs = np.nonzero(lab == z)
        if len(ys) < 1500: continue
        b = np.s_[ys.min():ys.max() + 1, xs.min():xs.max() + 1]; m = lab[b] == z
        alpha = np.clip((far[b] - limit * .45) / (limit * .8), 0, 1) * m
        if enclosed: alpha = np.maximum(alpha, solid(alpha))
        cut.append(Image.fromarray((np.dstack([v[b], alpha]) * 255).astype(np.uint8), 'RGBA'))
    print('  ', name, len(cut), 'motifs'); rng = np.random.default_rng(seed); W = N
    page = Image.new('RGBA', (W, W), back); placed = []; tries = 0; z = 0
    while len(placed) < count and tries < 60000:
        tries += 1; m = cut[z % len(cut)]; s = size[0] + rng.random() * (size[1] - size[0]); r = s * W / 2 * gap * (1 if tries < 30000 else .86)
        x, y = rng.random(2) * W
        if any(np.hypot((x - px + W / 2) % W - W / 2, (y - py + W / 2) % W - W / 2) < r + pr for px, py, pr in placed): continue
        f = s * W / max(m.size); p = m.resize((max(1, int(m.width * f)), max(1, int(m.height * f))), Image.LANCZOS)
        if turn: p = p.rotate((rng.random() * 2 - 1) * turn, expand=True, resample=Image.BICUBIC)
        for ox in (-W, 0, W):
            for oy in (-W, 0, W):
                q = (int(x - p.width / 2 + ox), int(y - p.height / 2 + oy))
                if q[0] < W and q[1] < W and q[0] + p.width > 0 and q[1] + p.height > 0:
                    full = Image.new('RGBA', (W, W), (0, 0, 0, 0)); full.paste(p, q); page = Image.alpha_composite(page, full)
        placed.append((x, y, r)); z += 1
    print('  ', len(placed), 'placed'); return np.asarray(page.convert('RGB'), np.float32) / 255

def slats(a, seed, cm, slat, gap, back='#171513', **k):
    """Upright slats with a dark gap between them."""
    x, y = grid(cm); i = np.floor(x / (slat + gap)); u = x - i * (slat + gap); e = np.minimum(u, slat - u)
    c = lay(a, seed, u, y / cm * (a.shape[0] * 2) / 6, np.full_like(u, 9.), (i, i * 0), px=(14, 6), soft=0, joint=0, **k)
    round_ = .80 + .20 * np.clip(e / .35, 0, 1); side = np.where(u < .3, 1.10, 1.0); g = np.array([int(back[n:n + 2], 16) for n in (1, 3, 5)]) / 255
    shadow = np.clip(1 - (u - slat) / gap, 0, 1); k2 = np.clip(e / .05 + .5, 0, 1)[..., None]
    return np.clip(c * (round_ * side)[..., None] * k2 + (g * (1 - .5 * shadow[..., None])) * (1 - k2), 0, 1)

def shiplap(a, seed, cm, h):
    x, y = grid(cm); j = np.floor(y / h); v = y - j * h
    c = lay(a, seed, v, x / cm * (a.shape[0] * 2) / 6, np.full_like(v, 9.), (j, j * 0), px=(14, 6), soft=0, joint=0, tone=.012, warm=.003)
    return np.clip(c * (1 - .62 * np.exp(-((v - .12) / .14) ** 2) - .12 * np.exp(-np.maximum(v - .3, 0) / .9) + .05 * np.exp(-(h - v) / .25))[..., None], 0, 1)

def flutes(rgb, cm, w):
    """Upright rounded flutes of a painted panel, light from the left."""
    x, y = grid(cm); u = (x / w) % 1; t = np.array([int(rgb[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255
    shade = .90 + .10 * np.sin(np.pi * u) ** .6 + .05 * np.cos(np.pi * u) - .22 * np.exp(-np.minimum(u, 1 - u) * w / .12)
    return np.clip(shade[..., None] * t, 0, 1)

def panels(a, seed, cm, width, gap=.35):
    """Flat veneer panels from floor to ceiling with a thin dark gap between them; the grain runs on without an end."""
    x, y = grid(cm); i = np.floor(x / width); u = x - i * width; e = np.minimum(u, width - u); h, w = a.shape[:2]
    c = take(a, rnd(seed, i) * w * 2 + u * 8, y / cm * h * 2) * (1 + .035 * (2 * rnd(seed + 1, i) - 1))[..., None]
    k = np.clip((e - gap / 2) / .1 + .5, 0, 1)[..., None]
    return np.clip(c * k + np.array([.09, .075, .06]) * (1 - k), 0, 1)

WARM = dict(tone=.07, warm=.012, joint=.06, soft=.12, px=(14, 4.4))
def glaze(c, p=1.5): return tint(mat('glaze'), c, p)
CLAY = tint(mat('clay', .9), '#b8765a', .9, .45) if os.path.exists(f'{SRC}/clay.png') else None
def lime(c, p=1.5): return seamless(tint(mat('lime'), c, p))

MAKE = {  # name: (how, centimetres when the pattern does not say it itself)
    # plain and modern
    'oak_natural_wide': (lambda: boards(tint(mat('oak'), '#c9a67c', 1.5, .2), 51, 192, 24, 192, grout='#7d6142', **{**WARM, 'tone': .028, 'warm': .006, 'px': (13, 3.7)}), 192),
    'porcelain_white_large': (lambda: bricks(tint(mat('lime'), '#e9e7e2', .5), 52, 240, 120, 120, tone=.02, joint=.1, soft=0, warm=.003, grout='#c2bfb8', px=(5.5, 5.5)), 240),
    'porcelain_grey_large': (lambda: bricks(tint(mat('lime'), '#bdbcb8', 1.0), 53, 240, 60, 120, tone=.02, joint=.1, soft=0, warm=.003, grout='#92908b', px=(5.5, 5.5)), 240),
    'porcelain_greige_large': (lambda: bricks(tint(mat('micro'), '#c3b8a9', 1.3), 54, 240, 120, 120, tone=.02, joint=.1, soft=0, warm=.003, grout='#978d7f', px=(5.5, 5.5)), 240),
    'stone_grey_large': (lambda: bricks(tint(mat('limestone'), '#8f8f8d', 1.3), 55, 240, 60, 120, tone=.02, joint=.1, soft=0, warm=.003, grout='#62625f', px=(5.5, 5.5)), 240),
    'microcement_white': (lambda: seamless(tint(mat('micro'), '#e6e3dd', .8)), 220),
    'microcement_grey': (lambda: seamless(tint(mat('micro'), '#aeaeac', 1.2)), 220),
    'microcement_charcoal': (lambda: seamless(tint(mat('micro'), '#6c6d70', 1.8)), 220),
    'tile_white_stack': (lambda: bricks(tint(mat('micro'), '#efeeea', .5), 56, 90, 7.5, 30, tone=.012, joint=.1, soft=.1, grout='#bcbab4', px=(12, 12), warm=0), 90),
    'tile_greige_stack': (lambda: bricks(tint(mat('micro'), '#c5b9a8', .8), 57, 90, 7.5, 30, tone=.025, joint=.1, soft=.1, grout='#ded7cb', px=(12, 12), warm=0), 90),
    'tile_black_stack': (lambda: bricks(tint(mat('micro'), '#37383b', 1.4), 58, 90, 7.5, 30, tone=.06, joint=.1, soft=.1, grout='#6a6b6e', px=(12, 12), warm=0), 90),
    'panel_oak': (lambda: panels(tint(mat('oak'), '#cba87e', 1.4, .2), 59, 180, 60), 180),
    'panel_walnut': (lambda: panels(mat('walnut'), 60, 180, 60), 180),
    'fluted_white': (lambda: flutes('#efece6', 60, 3), 60),
    'limewash_white': (lambda: lime('#ebe6dc', 1.0), 260),
    'limewash_greige': (lambda: lime('#c2b7a7', 1.4), 260),
    'carpet_plush_greige': (lambda: seamless(tint(mat('plush'), '#b9afa1')), 90),
    'carpet_plush_charcoal': (lambda: seamless(tint(mat('plush'), '#55565a')), 90),
    # the rest
    'oak_pale_boards': (lambda: boards(mat('oak'), 1, 160, 20, 160, grout='#8a7557', **WARM), 160),
    'oak_pale_herringbone': (lambda: herringbone(mat('oak'), 2, 11, 5, grout='#8a7557', **WARM), 0),
    'oak_pale_chevron': (lambda: chevron(mat('oak'), 3, 4, 42, 14, grout='#8a7557', **WARM), 0),
    'oak_grey_boards': (lambda: boards(tint(mat('oak'), '#a7a199', 1.5, .12), 4, 160, 20, 160, grout='#5f5b55', **{**WARM, 'warm': 0}), 160),
    'oak_smoked_boards': (lambda: boards(mat('smoked'), 5, 160, 20, 160, grout='#1f1813', **{**WARM, 'tone': .12}), 160),
    'oak_smoked_herringbone': (lambda: herringbone(mat('smoked'), 6, 11, 5, grout='#1f1813', **{**WARM, 'tone': .13}), 0),
    'walnut_boards': (lambda: boards(mat('walnut'), 7, 160, 16, 160, grout='#24150c', **WARM), 160),
    'walnut_chevron': (lambda: chevron(mat('walnut'), 8, 4, 42, 14, grout='#24150c', **WARM), 0),
    'ash_white_boards': (lambda: boards(mat('ash'), 9, 160, 16, 160, grout='#a9a59d', **{**WARM, 'tone': .035, 'warm': .004}), 160),
    'barn_boards': (lambda: boards(mat('barn'), 10, 150, 15, 150, grout='#1d1712', tone=.16, warm=.04, joint=.12, soft=.2, px=(14, 4.7)), 150),
    'slats_oak': (lambda: slats(mat('oak') * np.array([.93, .84, .72], np.float32), 11, 110, 4, 1.5, tone=.08), 110),
    'slats_walnut': (lambda: slats(mat('walnut'), 12, 110, 4, 1.5, tone=.10), 110),
    'shiplap_white': (lambda: shiplap(mat('ash'), 13, 112, 14), 112),
    'zellige_white': (lambda: bricks(glaze('#f1eee7', .8), 14, 80, 10, 10, tone=.03, joint=.10, soft=.22, grout='#bdb7ab', px=(20, 20), warm=.012), 80),
    'zellige_blue': (lambda: bricks(glaze('#33597c', 2.6), 15, 80, 10, 10, tone=.24, joint=.10, soft=.22, grout='#c9c6bd', px=(20, 20), warm=.03), 80),
    'zellige_blush': (lambda: bricks(glaze('#ead0c5', .8), 16, 80, 10, 10, tone=.035, joint=.10, soft=.22, grout='#d8cfc4', px=(20, 20), warm=.03), 80),
    'tile_sage_stack': (lambda: bricks(glaze('#9db097', .9), 17, 90, 7.5, 30, tone=.04, joint=.12, soft=.22, grout='#dcd9cf', px=(18, 18), warm=.02), 90),
    'tile_finger_white': (lambda: bricks(glaze('#f1efea', .8), 18, 60, 2, 15, tone=.025, joint=.12, soft=.16, grout='#c4c0b7', px=(20, 20), warm=.01), 60),
    'tile_scale_teal': (lambda: scales(glaze('#2f6f6b', 2.4), 19, 10, 8, tone=.20, joint=.12, soft=.25, grout='#d6d2c6', px=(20, 20), warm=.03), 0),
    'terracotta_hex': (lambda: hexes(CLAY, 20, 20, 5, tone=.09, joint=.25, soft=.3, grout='#c9b49c', px=(16, 16), warm=.03), 0),
    'terracotta_square': (lambda: bricks(CLAY, 21, 120, 30, 30, tone=.15, joint=.35, soft=.4, grout='#bfab94', px=(14, 14), warm=.03), 120),
    'tile_star_blue': (lambda: encaustic('enc_star', 22), 80),
    'tile_petal_black': (lambda: encaustic('enc_petal', 23, grout='#9c9a95'), 80),
    'tile_leaf_sage': (lambda: encaustic('enc_leaf', 24), 80),
    'marble_checker_green': (lambda: checker(mat('calacatta', .5), mat('verde', .5), 25, 120, 30, tone=.07, joint=.08, soft=0, grout='#a7a59d', px=(12, 12), warm=.01), 120),
    'tile_anthracite': (lambda: bricks(tint(mat('micro'), '#585b5f', 2.0), 26, 120, 60, 60, tone=.06, joint=.12, soft=0, grout='#2c2d2f', px=(10, 10), warm=.01), 120),
    'marble_green': (lambda: bricks(mat('verde', .5), 27, 160, 80, 80, tone=.07, joint=.05, soft=0, grout='#1c2b22', px=(8, 8), warm=0), 160),
    'marble_rose': (lambda: bricks(mat('rose', .5), 28, 160, 80, 80, tone=.05, joint=.05, soft=0, grout='#b99c95', px=(8, 8), warm=0), 160),
    'marble_gold': (lambda: bricks(mat('calacatta', .3), 29, 160, 80, 160, tone=.03, joint=.05, soft=0, grout='#c9c5bc', px=(6, 4.4), warm=0), 160),
    'limestone_flags': (lambda: bricks(mat('limestone'), 30, 180, 90, 60, .5, tone=.09, joint=.2, soft=.2, grout='#b5a994', px=(8, 8), warm=.015), 180),
    'microcement': (lambda: seamless(mat('micro')), 220),
    'concrete_board': (lambda: seamless(mat('board')), 170),
    'limewash_sand': (lambda: lime('#d9c6a8'), 260),
    'limewash_terracotta': (lambda: lime('#d09a84', 1.5), 260),
    'limewash_sage': (lambda: lime('#a3ae98', 1.8), 260),
    'limewash_blue': (lambda: lime('#7f95a6', 1.9), 260),
    'limewash_charcoal': (lambda: lime('#6b6c70', 2.2), 260),
    'carpet_wool_loop': (lambda: seamless(mat('loop'), .08), 60),
    'carpet_plush_grey': (lambda: seamless(mat('plush')), 90),
    'carpet_plush_sand': (lambda: seamless(tint(mat('plush'), '#cdb99c')), 90),
    'carpet_plush_green': (lambda: seamless(tint(mat('plush'), '#5f7360')), 90),
    'carpet_plush_blue': (lambda: seamless(tint(mat('plush'), '#516a86')), 90),
    'carpet_sisal': (lambda: seamless(mat('sisal'), .08), 60),
    'paper_jungle': (lambda: scatter('m_jungle', 41, '#12312b', 26, (.24, .34), 35, gap=.70), 130),
    'paper_dreams': (lambda: scatter('m_kids', 42, '#f1e9da', 17, (.14, .20), 8, gap=1.08, enclosed=True), 95),
    'paper_crane': (lambda: scatter('m_crane', 43, '#b7cccb', 12, (.26, .36), 6, limit=.07, gap=.92, enclosed=True), 140),
}

SOFT = ('porcelain_white_large', 'porcelain_grey_large', 'porcelain_greige_large', 'microcement_white', 'microcement_grey', 'microcement_charcoal', 'tile_white_stack', 'tile_greige_stack', 'tile_black_stack', 'fluted_white', 'limewash_white', 'limewash_greige',
        'microcement', 'tile_anthracite', 'marble_gold', 'limewash_charcoal', 'limewash_terracotta', 'ash_white_boards', 'paper_dreams', 'paper_crane', 'shiplap_white')  # faint detail that a stronger squeeze would wipe out

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, (how, cm) in MAKE.items():
        if ONLY and name not in ONLY: continue
        try: made = how()
        except FileNotFoundError as e: print('no material yet', name, os.path.basename(str(e.filename))); continue
        if isinstance(made, tuple): made, cm = made
        im = Image.fromarray((np.clip(made, 0, 1) * 255).astype(np.uint8)).resize((S, S), Image.LANCZOS)
        im = im.filter(ImageFilter.UnsharpMask(.8, 45, 0)); im.save(f'{OUT}/{name}.webp', quality=86 if name in SOFT else 70, method=6)
        c = np.asarray(im).reshape(-1, 3).mean(0)
        print(f"{name} {cm:.0f} cm #{''.join('%02x' % int(v) for v in c)} {os.path.getsize(f'{OUT}/{name}.webp') // 1024} KB", flush=True)
