"""Small pictures of every material for the pickers: public/textures/s/<id>.webp, 144 px.

Run it after adding or changing anything in public/textures:  python tools/make-swatches.py
"""
import glob, os
from PIL import Image

here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures')
os.makedirs(os.path.join(here, 's'), exist_ok=True)
total = 0
for path in sorted(glob.glob(os.path.join(here, '*.webp'))):
    out = os.path.join(here, 's', os.path.basename(path))
    Image.open(path).convert('RGB').resize((144, 144), Image.LANCZOS).save(out, quality=68, method=6)
    total += os.path.getsize(out)
print(len(os.listdir(os.path.join(here, 's'))), 'swatches,', total // 1024, 'KB')
