# Lays a photographed leafy spray (spray.png, transparent background, from the
# team's ElevenLabs image account, 22 Dec 2026) out as the tree's leaf card: five
# smaller copies fanned from the stalk end, so a 1 m card carries hand-sized
# leaves. Also makes the canopy's inner texture from the hedge leaves.
#
#   python tools/blender/make_leafcard_photo.py <folder with spray.png>
import os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
S = 1024
src = Image.open(os.path.join(sys.argv[1], 'spray.png')).convert('RGBA')
src = src.crop(src.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox())
card = Image.new('RGBA', (S, S), (0, 0, 0, 0))
# (centre x, centre y, turn, width) from the back to the front
for cx, cy, turn, w in [(0.32, 0.30, 52, 0.62), (0.70, 0.30, -48, 0.62), (0.26, 0.62, 18, 0.56), (0.74, 0.62, -16, 0.56), (0.5, 0.42, 88, 0.74), (0.5, 0.74, 4, 0.66)]:
    k = w * S / src.width
    p = src.resize((round(src.width * k), round(src.height * k)), Image.LANCZOS).rotate(turn, Image.BICUBIC, expand=True)
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    layer.paste(p, (round(cx * S - p.width / 2), round(cy * S - p.height / 2)))
    card = Image.alpha_composite(card, layer)
a = np.asarray(card, np.float32) / 255
rgb, al = a[..., :3], a[..., 3:]
grey = rgb.mean(2, keepdims=True)
rgb = np.clip((grey + (rgb - grey) * 0.8) * 1.18, 0, 1)
# Leaf colour carries on under the clear parts, or edges go dark when shrunk.
mean = (rgb * al).sum((0, 1)) / al.sum()
rgb = rgb * al + mean * (1 - al)
card = Image.fromarray((np.concatenate([rgb, al], 2) * 255).astype('uint8')).resize((336, 336), Image.LANCZOS)
card.save(os.path.join(HERE, 'textures', 'leafcard_tree.png'), optimize=True)
hedge = Image.open(os.path.join(HERE, '..', '..', 'public', 'textures', 'scene_hedge.webp')).convert('RGB')
hedge.point(lambda v: int(v * 0.85)).resize((256, 256), Image.LANCZOS).save(os.path.join(HERE, 'textures', 'canopy.jpg'), quality=80)
