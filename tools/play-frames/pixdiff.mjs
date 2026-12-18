// Pixel diff of two PNGs: node pixdiff.mjs <a> <b>  (bbox + count of differing pixels, per 100-row band)
import sharp from 'sharp';
const [a, b] = process.argv.slice(2);
const A = await sharp(a).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const B = await sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true });
console.log(A.info.width + 'x' + A.info.height, B.info.width + 'x' + B.info.height);
const { width: W, height: H } = A.info; let n = 0, big = 0, maxd = 0, x0 = W, x1 = -1, y0 = H, y1 = -1; const bands = {};
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2])); if (d) { n++; if (d > 16) big++; maxd = Math.max(maxd, d); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); const k = Math.floor(y / 100) * 100; bands[k] = (bands[k] || 0) + 1; } }
console.log(n ? `differing px ${n} (>16: ${big}, max ${maxd}), bbox x ${x0}-${x1}, y ${y0}-${y1}` : 'pixel-identical');
if (n) console.log('by 100-row band', JSON.stringify(bands));
