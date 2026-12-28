import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hd-perf-'));
removeAtExit(dir);
try {
  const out = join(dir, 'perf.mjs');
  await build({ entryPoints: ['src/lib/perfTier.ts'], bundle: true, format: 'esm', platform: 'node', outfile: out });
  const { autoTierForDevice, tierCaps, iosTierForModel, nextAndroidFrame } = await import(pathToFileURL(out).href);
  // Simulate demand invalidations on every display refresh (orbit damping).
  for (const hz of [60, 90, 120, 144]) {
    let due = 0;
    let draws = 0;
    for (let tick = 0; tick < hz * 10; tick++) {
      const now = 1000 + tick * 1000 / hz + (tick % 2) * 0.6;
      const next = nextAndroidFrame(now, due);
      if (next === null) continue;
      draws++;
      due = next;
    }
    assert.ok(draws <= 301 && draws >= 240, `${hz} Hz display: ${draws} draws in 10 s`);
  }
  const afterPause = nextAndroidFrame(5000, 100);
  assert.ok(afterPause > 5000, 'a resumed renderer draws immediately');
  assert.equal(nextAndroidFrame(5016, afterPause), null, 'no burst of catch-up draws');
  assert.ok(nextAndroidFrame(5034, afterPause) > 5034, 'a deferred last input can be drawn');
  const { WEAK_GPU, GOOD_GPU, liveSampling } = await import(pathToFileURL(out).href);
  const android = (gpu, memory = 8) => autoTierForDevice({ nativeAndroid: true, touch: true, cores: 8, memory, gpu });
  assert.equal(android(''), 'low', 'Android with an unknown GPU stays low');
  assert.equal(autoTierForDevice({ nativeAndroid: true, touch: true, cores: 8, memory: 8 }), 'low', 'Android Auto never guesses GPU capability from CPU/RAM');
  // The phones in the Dec 2026 ANR reports: PowerVR, small Malis, old Adrenos.
  for (const gpu of ['PowerVR Rogue GE8320', 'PowerVR B-Series BXM-8-256', 'Mali-G52 MC2', 'Mali-G57 MC2', 'Mali-G72 MP3', 'Adreno (TM) 506', 'Adreno (TM) 610']) {
    assert.ok(WEAK_GPU.test(gpu), gpu + ' is weak');
    assert.equal(android(gpu), 'low', gpu + ' stays low');
  }
  for (const gpu of ['Adreno (TM) 650', 'Adreno (TM) 740', 'Adreno (TM) 830', 'Mali-G78 MP14', 'Mali-G710 MC10', 'Mali-G610 MC6', 'Immortalis-G715', 'Samsung Xclipse 940', 'Mali-G72 MP18']) {
    assert.ok(!WEAK_GPU.test(gpu) && GOOD_GPU.test(gpu), gpu + ' is good');
    assert.equal(android(gpu), 'high', gpu + ' gets full touch quality');
  }
  for (const gpu of ['Adreno (TM) 618', 'Adreno (TM) 619', 'Mali-G57 MC3', 'Mali-G68 MC4', 'Mali-G615 MC2']) {
    assert.equal(android(gpu), 'low', gpu + ' (not on the strong list) stays low');
  }
  assert.equal(android('Adreno (TM) 740', 4), 'low', 'a 4 GB phone stays low even with a good GPU');
  assert.equal(android('Adreno (TM) 740', 0), 'high', 'unknown memory does not block a good GPU');
  assert.equal(autoTierForDevice({ nativeAndroid: true, touch: true, cores: 8, memory: 8, gpu: 'Adreno (TM) 740', froze: true }), 'low', 'a phone that froze once stays low');
  assert.equal(autoTierForDevice({ nativeAndroid: false, touch: true, cores: 8, memory: 8, froze: true }), 'low', 'froze applies on the web too');
  assert.equal(autoTierForDevice({ nativeAndroid: false, touch: false, cores: 4, memory: 2 }), 'high', 'Desktop remains high');
  assert.equal(autoTierForDevice({ nativeAndroid: false, touch: true, cores: 4, memory: 2 }), 'low', 'Budget browser device remains low');
  assert.equal(autoTierForDevice({ nativeAndroid: false, touch: true, cores: 8, memory: 8 }), 'high', 'Capable non-native touch browser remains high');
  const low = tierCaps('low', true);
  assert.equal(low.shadows, false);
  assert.equal(low.contactShadows, false);
  assert.equal(low.post, false);
  assert.equal(low.maxDpr, 1);
  const phone = 412 * 860;
  const smooth = liveSampling('low', phone, false, '');
  assert.equal(smooth.antialias, true, 'smooth edges on a phone without increasing DPR');
  assert.ok(smooth.minScale >= 0.8 && smooth.minScale < 1, 'keep orbit readable while still reducing load');
  for (const fallback of [
    liveSampling('low', phone, true, 'Adreno (TM) 740'),
    liveSampling('low', phone, false, 'PowerVR Rogue GE8320'),
    liveSampling('low', phone, false, 'Mali-G52 MC2'),
    liveSampling('low', 1024 * 768, false, ''),
  ]) assert.deepEqual(fallback, { antialias: false, minScale: 0.6 });
  assert.equal(liveSampling('high', 1920 * 1080).antialias, true);
  assert.equal(liveSampling('mid', 1024 * 768).antialias, true);
  assert.equal(iosTierForModel('iPad11,6'), 'low', 'iPad 8th gen (A12) is low');
  assert.equal(iosTierForModel('iPad12,1'), 'low', 'iPad 9th gen (A13) is low');
  assert.equal(iosTierForModel('iPad13,18'), 'mid', 'iPad 10th gen (A14) is mid');
  assert.equal(iosTierForModel('iPad13,4'), 'high', 'M1 iPad Pro is high');
  assert.equal(iosTierForModel('iPad14,1'), 'mid', 'iPad mini 6 (A15) is mid');
  assert.equal(iosTierForModel('iPad16,3'), 'high', 'M4 iPad Pro is high');
  assert.equal(iosTierForModel('iPhone11,8'), 'low', 'iPhone XR (A12) is low');
  assert.equal(iosTierForModel('iPhone13,2'), 'mid', 'iPhone 12 (A14) is mid');
  assert.equal(iosTierForModel('iPhone14,5'), 'high', 'iPhone 13 (A15) is high');
  assert.equal(iosTierForModel('iPhone18,1'), 'high', 'newer iPhones are high');
  assert.equal(iosTierForModel('arm64'), null, 'unknown id falls back');
  assert.equal(iosTierForModel(''), null, 'missing id falls back');
  assert.equal(tierCaps('mid', true, true).maxDpr, 1.5, 'mid on iPad renders at 1.5x');
  assert.equal(tierCaps('mid', true, false).maxDpr, 2, 'mid on a phone stays 2x');
  console.log('Performance tier tests passed');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
