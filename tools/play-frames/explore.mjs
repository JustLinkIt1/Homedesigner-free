// Ad-hoc exploration used while choosing cameras: prints what stands in a
// sample's rooms, then shoots a list of orbit or walk variants in one session.
//   node explore.mjs <out-dir> <sample title> orbit|walk '<json array of variants>'
import { mkdirSync } from 'node:fs';
import { startRig, newPhone } from './rig.mjs';
import { openSample, to3d, setOrbit, assertClean, ownPro } from './lib.mjs';

const [out, title, mode, variants] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const { browser, stop } = await startRig();
const { page, errors } = await newPhone(browser);
await openSample(page, title);
console.log(JSON.stringify(await page.evaluate(() => {
  const s = window.useDesign.getState();
  return s.furniture.map((f) => `${f.type}@${Math.round(f.position.x)},${Math.round(f.position.y)}`);
})));
await to3d(page, Number(process.env.SETTLE || 9000));
await page.evaluate((walk) => {
  const s = window.useDesign.getState();
  s.setDollhouse(true);
  s.setStreet(false);
  s.setSunTime(13);
  if (walk) s.setWalkMode(true);
}, mode === 'walk');
await page.waitForTimeout(1500);
let i = 0;
for (const v of JSON.parse(variants || '[]')) {
  if (v.sun !== undefined) await page.evaluate((b) => window.useDesign.getState().setSunTime(b), v.sun);
  if (mode === 'walk') {
    const heading = () => page.evaluate(() => {
      const s = window.__r3f();
      const d = s.camera.getWorldDirection(s.camera.position.clone());
      return (Math.atan2(d.x, -d.z) * 180) / Math.PI;
    });
    await page.evaluate((p) => { const s = window.__r3f(); s.camera.position.x = p.x; s.camera.position.z = p.z; s.invalidate(); }, v);
    const box = await page.locator('.walk-look').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height * 0.4;
    for (let k = 0; k < 20; k++) {
      const diff = ((v.yaw - (await heading()) + 540) % 360) - 180;
      if (Math.abs(diff) < 1.5) break;
      const step = Math.max(-120, Math.min(120, diff * 1.5));
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + step, cy, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(300);
    }
    if (v.pitch) {
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx, cy + v.pitch, { steps: 6 });
      await page.mouse.up();
    }
    await page.mouse.move(5, 300);
    await page.waitForTimeout(1800);
    console.log(i, 'cam', await page.evaluate(() => window.__r3f().camera.position.toArray().map((n) => +n.toFixed(2))), 'heading', (await heading()).toFixed(0));
  } else {
    await setOrbit(page, v);
    await page.waitForTimeout(2000);
  }
  await ownPro(page);
  await page.screenshot({ path: `${out}/v${i++}.png`, timeout: 120000 });
}
console.log('clean', await assertClean(page), 'errors', errors);
await stop();
process.exit(0);
