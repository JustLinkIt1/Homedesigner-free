"""Draw the stacked-stone and cedar-cladding wall textures in public/textures.

    python tools/make-modern-textures.py

Two faces a modern flat-roofed house is clad in, drawn to a real size so they
tile without a seam:

  ledgestone       dry-stacked ledger stone: thin grey strips of uneven length
                   and height, no mortar, each standing a little proud of or
                   behind its neighbours. One image is 120 cm each way.
  cedar_cladding   horizontal cedar boards, 12.5 cm to the board with a shadow
                   gap, eight boards to the image, which is 100 cm each way.

The result is deterministic: the same script always writes the same files.
"""
import os
import random

import numpy as np
from PIL import Image, ImageFilter

SIZE = 512
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'textures')


def wrap_blur(arr, radius):
    """Gaussian blur that wraps at the edges, so the tile has no seam."""
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    big = Image.new(img.mode, (SIZE * 3, SIZE * 3))
    for i in range(3):
        for j in range(3):
            big.paste(img, (i * SIZE, j * SIZE))
    out = big.filter(ImageFilter.GaussianBlur(radius)).crop((SIZE, SIZE, SIZE * 2, SIZE * 2))
    return np.asarray(out).astype(np.float32)


def streaks(rnd, length, height, strength):
    """Noise drawn out along x: a few wrapped columns stretched to full width."""
    cols = max(4, SIZE // length)
    small = rnd.normal(0, 1, (height, cols)).astype(np.float32)
    small = np.concatenate([small, small[:, :1]], axis=1)
    img = Image.fromarray(small, mode='F').resize((SIZE + SIZE // cols, height), Image.BICUBIC)
    return np.asarray(img)[:, :SIZE] * strength


def save(name, arr):
    path = os.path.join(OUT, name + '.webp')
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(path, 'WEBP', quality=88, method=6)
    print(name, os.path.getsize(path), 'bytes')


def ledgestone():
    rnd = random.Random(41)
    nrnd = np.random.default_rng(41)
    px_cm = SIZE / 120
    base = np.array([172, 169, 164], np.float32)
    img = np.zeros((SIZE, SIZE, 3), np.float32)
    # Course heights from 3 to 8 cm, made to fill the image exactly.
    heights = []
    while sum(heights) < SIZE - 3 * px_cm:
        heights.append(rnd.choice([3, 3.5, 4, 4, 5, 5, 6, 8]) * px_cm)
    scale = SIZE / sum(heights)
    edges = [0]
    for h in heights:
        edges.append(edges[-1] + h * scale)
    edges = [int(round(e)) for e in edges]
    for r in range(len(heights)):
        y0, y1 = edges[r], edges[r + 1]
        x = rnd.randrange(SIZE)
        start = x
        while x < start + SIZE:
            w = int(rnd.uniform(14, 46) * px_cm)
            if start + SIZE - (x + w) < 12 * px_cm:
                w = start + SIZE - x
            light = rnd.uniform(-20, 20)
            warm = rnd.uniform(-5, 5)
            # About one stone in six is a rusty or a charcoal piece.
            k = rnd.random()
            if k < 0.09:
                warm += 10
                light -= 6
            elif k < 0.17:
                light -= 26
            # How far the stone stands out: proud ones catch more light.
            proud = rnd.uniform(-1, 1)
            tone = base + light + proud * 9 + np.array([warm, warm * 0.45, -warm * 0.6], np.float32)
            for xx in range(x, x + w):
                img[y0:y1, xx % SIZE] = tone
            # Split face: lit along the top arris, in shade towards the bottom.
            rows = np.arange(y1 - y0, dtype=np.float32) / max(1, y1 - y0 - 1)
            shade = (0.5 - rows) * 16
            for xx in range(x, x + w):
                img[y0:y1, xx % SIZE] += shade[:, None]
            # The dry joint: a dark line under and at the end of every stone.
            for xx in range(x, x + w):
                img[y1 - 1, xx % SIZE] = tone * 0.42
                if proud < -0.2:
                    img[y0, xx % SIZE] = tone * 0.6
            img[y0:y1, (x + w - 1) % SIZE] = tone * 0.45
            x += w
    # Cleft texture: coarse mottling plus streaks along the bedding.
    mott = wrap_blur(nrnd.normal(128, 60, (SIZE, SIZE)), 2.2) - 128
    img += (mott * 0.55)[:, :, None]
    img += streaks(nrnd, 40, SIZE, 5.0)[:, :, None]
    img += nrnd.normal(0, 4.0, (SIZE, SIZE, 1))
    save('ledgestone', wrap_blur(img, 0.5))


def cedar():
    rnd = random.Random(53)
    nrnd = np.random.default_rng(53)
    boards = 8
    bh = SIZE // boards
    base = np.array([168, 112, 70], np.float32)
    img = np.zeros((SIZE, SIZE, 3), np.float32)
    for b in range(boards):
        y0 = b * bh
        light = rnd.uniform(-15, 15)
        red = rnd.uniform(-7, 9)
        tone = base + light + np.array([red, 0, -red * 0.7], np.float32)
        img[y0:y0 + bh] = tone
        # Grain: long streaks, darker late-wood lines, wrapped along the board.
        g = streaks(nrnd, 170, bh, 1.0)
        fine = streaks(nrnd, 60, bh, 1.0)
        lines = np.where(g > 0.75, -(g - 0.75) * 34, 0)
        img[y0:y0 + bh] += (g * 7 + fine * 3.5 + lines)[:, :, None] * np.array([1, 0.82, 0.62], np.float32)
        # A butt joint on some boards.
        if rnd.random() < 0.5:
            jx = rnd.randrange(SIZE)
            img[y0:y0 + bh, jx] *= 0.55
            img[y0:y0 + bh, (jx + 1) % SIZE] *= 0.86
        # Board profile: lit top edge, then the shadow gap below the board.
        img[y0 + 1] += 14
        img[y0 + 2] += 6
        img[y0 + bh - 4] *= 0.86
        img[y0 + bh - 3] *= 0.6
        img[y0 + bh - 2] *= 0.3
        img[y0 + bh - 1] *= 0.24
        img[y0] *= 0.55
    img += nrnd.normal(0, 2.5, (SIZE, SIZE, 1))
    save('cedar_cladding', wrap_blur(img, 0.45))


def rock():
    """Basalt for the garden boulder (tools/blender/textures/rock.jpg)."""
    nrnd = np.random.default_rng(67)
    img = np.full((SIZE, SIZE, 3), (150, 147, 143), np.float32)
    img += (wrap_blur(nrnd.normal(128, 70, (SIZE, SIZE)), 9) - 128)[:, :, None] * 1.5
    img += (wrap_blur(nrnd.normal(128, 70, (SIZE, SIZE)), 2.0) - 128)[:, :, None] * 0.6
    img += nrnd.normal(0, 7.0, (SIZE, SIZE, 1))
    # A touch of lichen warmth in the hollows of the coarse pattern.
    warm = np.clip(wrap_blur(nrnd.normal(128, 70, (SIZE, SIZE)), 14) - 131, 0, None)
    img += warm[:, :, None] * np.array([1.6, 1.2, 0.2], np.float32)
    return wrap_blur(img, 0.5)


BLENDER = os.path.join(os.path.dirname(__file__), 'blender', 'textures')


def jpg(name, arr):
    path = os.path.join(BLENDER, name + '.jpg')
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(path, 'JPEG', quality=86)
    print(name + '.jpg', os.path.getsize(path), 'bytes')


ledgestone()
cedar()
# The models of tools/blender/modern_pack.py wear the same stone, and a basalt.
jpg('ledgestone', np.asarray(Image.open(os.path.join(OUT, 'ledgestone.webp')).convert('RGB')))
jpg('rock', rock())
# Boxwood: the library's leaf photo, darkened to the deep green of a clipped ball.
leaf = np.asarray(Image.open(os.path.join(BLENDER, 'foliage.jpg')).convert('RGB')).astype(np.float32)
jpg('boxleaf', leaf * np.array([0.5, 0.56, 0.5], np.float32))
