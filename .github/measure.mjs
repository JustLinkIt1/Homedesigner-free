// How much wider is a name at its real size than the same name measured at 100 px and scaled? node measure.mjs <engine>
import { createRequire } from 'node:module';
const pw = createRequire(process.env.PW_ROOT ?? 'C:/Projects/DeepBlue/squid-work/hd-12315/package.json')('playwright');
const b = await pw[process.argv[2] ?? 'webkit'].launch(), p = await b.newPage();
console.log(process.argv[2], JSON.stringify(await p.evaluate(() => {
  const c = document.createElement('canvas').getContext('2d'), out = {};
  for (const bold of ['bold ', '']) for (const t of bold ? ['Room 1', 'Kitchen', 'Courtyard', 'Primary Bedroom', 'Forecourt', 'Wohnzimmer', 'Cozinha e sala', '寝室', 'Спальня'] : ['36.00 m²', '1,234 ft²']) {
    c.font = `${bold}100px Arial`; const w = c.measureText(t).width; let hi = -9, lo = 9, at = 0, hiPx = -9, over = 0, n = 0, big = -9;
    for (let f = 4; f < 260; f *= 1.013) { c.font = `normal normal ${bold || 'normal '}${f}px Arial`; const m = c.measureText(t).width, r = m / ((w * f) / 100) - 1; n++; if (r > 1e-9) over++; if (r > hi) { hi = r; at = f; } lo = Math.min(lo, r); hiPx = Math.max(hiPx, m - (w * f) / 100); if (f > 14) big = Math.max(big, r); }
    out[bold + t] = `widest +${(hi * 100).toFixed(2)}% at ${at.toFixed(1)}px, above 14px +${(big * 100).toFixed(2)}%, narrowest ${(lo * 100).toFixed(2)}%, at most ${hiPx.toFixed(2)}px more, wider in ${over} of ${n}`;
  }
  return out;
}), null, 1));
await b.close();
