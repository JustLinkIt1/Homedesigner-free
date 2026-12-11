import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hd-perf-'));
try {
  const out = join(dir, 'perf.mjs');
  await build({ entryPoints: ['src/lib/perfTier.ts'], bundle: true, format: 'esm', platform: 'node', outfile: out });
  const { autoTierForDevice, tierCaps } = await import(pathToFileURL(out).href);
  const { WEAK_GPU, GOOD_GPU } = await import(pathToFileURL(out).href);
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
  console.log('Performance tier tests passed');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
