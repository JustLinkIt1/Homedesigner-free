"""Turn generated pictures into the 3D scene's tiling surfaces.

  python tools/make-scene-textures.py <folder with lawn.png hedge.png rug.png paving.jpg treeline.png>

The sources came from the team's ElevenLabs image account (22 Dec 2026). Each one
is cropped square, evened out (no light or dark side, or the repeat shows from
above), cross-faded over its own edges so it tiles, and saved small: together
they add well under 350 KB to the app. Needs Pillow and numpy.
"""
import os, sys
import numpy as np
from PIL import Image, ImageFilter

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'textures')


def load(name, side=720):
    im = Image.open(os.path.join(SRC, name)).convert('RGB')
    x, y = (im.width - side) // 2, (im.height - side) // 2
    return np.asarray(im.crop((x, y, x + side, y + side)), np.float32) / 255


def even(a, radius):
    """Divide out the broad light and dark drift."""
    im = Image.fromarray((a * 255).astype('uint8'))
    big = np.pad(np.asarray(im), ((radius, radius), (radius, radius), (0, 0)), 'reflect')
    low = np.asarray(Image.fromarray(big).filter(ImageFilter.GaussianBlur(radius / 2)), np.float32)[radius:-radius, radius:-radius] / 255
    return np.clip(a * (low.mean((0, 1)) / np.maximum(low, 0.02)), 0, 1)


def tile(a, band):
    """Cross-fade the last `band` pixels into the first, each way."""
    for axis in (0, 1):
        a = np.moveaxis(a, axis, 0)
        n = a.shape[0] - band
        t = np.linspace(0, 1, band)[:, None, None]
        t = t * t * (3 - 2 * t)
        out = a[:n].copy()
        # Keep the contrast a plain average would wash out in the overlap.
        k = np.sqrt(t * t + (1 - t) ** 2)
        mean = a.mean((0, 1))
        out[:band] = ((a[:band] - mean) * t + (a[n:] - mean) * (1 - t)) / k + mean
        a = np.moveaxis(out, 0, axis)
    return np.clip(a, 0, 1)


def grade(a, mean, sat=1.0, contrast=1.0):
    """Move to a chosen average colour, with less or more colour and contrast."""
    m = a.mean((0, 1))
    grey = a.mean(2, keepdims=True)
    a = grey + (a - grey) * sat
    a = (a - a.mean((0, 1))) * contrast + np.asarray(mean, np.float32)
    return np.clip(a, 0, 1)


def save(a, name, size, quality):
    p = os.path.join(OUT, name + '.webp')
    Image.fromarray((a * 255 + 0.5).astype('uint8')).resize((size, size), Image.LANCZOS).save(p, 'WEBP', quality=quality, method=6)
    print(name, size, os.path.getsize(p) // 1024, 'KB')


if __name__ == '__main__':
    save(grade(tile(even(load('lawn.png'), 90), 110), (0.435, 0.475, 0.29), 0.6, 1.05), 'scene_lawn', 512, 62)
    save(grade(tile(even(load('hedge.png'), 120), 90), (0.225, 0.29, 0.175), 0.7, 1.0), 'scene_hedge', 512, 62)
    # Four slabs by four, joints on the picture's edge: it tiles as it is.
    pave = np.asarray(Image.open(os.path.join(SRC, 'paving.jpg')).convert('RGB'), np.float32) / 255
    save(grade(even(pave, 256), (0.70, 0.675, 0.63), 0.75, 1.1), 'scene_paving', 512, 58)
    # Neutral and centred on a light grey, so a rug takes exactly its own colour.
    rug = tile(even(load('rug.png'), 80), 80).mean(2, keepdims=True).repeat(3, 2)
    save(grade(rug, (0.8, 0.8, 0.8), 1.0, 0.95), 'scene_weave', 384, 60)
    if os.path.exists(os.path.join(SRC, 'treeline.png')):
        im = Image.open(os.path.join(SRC, 'treeline.png')).convert('RGBA')
        a = np.asarray(im, np.float32) / 255
        band = 160
        n = a.shape[1] - band
        t = np.linspace(0, 1, band)[None, :, None]
        a[:, :, :3] *= a[:, :, 3:]
        out = a[:, :n].copy()
        out[:, :band] = a[:, :band] * t + a[:, n:] * (1 - t)
        out[:, :, :3] /= np.maximum(out[:, :, 3:], 1e-3)
        rows = np.where(out[:, :, 3].max(1) > 0.3)[0]
        im = Image.fromarray((np.clip(out[rows[0]:], 0, 1) * 255).astype('uint8')).resize((1024, 384), Image.LANCZOS)
        p = os.path.join(OUT, 'scene_treeline.webp')
        im.save(p, 'WEBP', quality=60, alpha_quality=70, method=6)
        print('scene_treeline', os.path.getsize(p) // 1024, 'KB')
