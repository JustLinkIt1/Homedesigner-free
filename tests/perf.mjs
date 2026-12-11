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
  const { autoTierForDevice, tierCaps, iosTierForModel } = await import(pathToFileURL(out).href);
  assert.equal(autoTierForDevice({ nativeAndroid: true, touch: true, cores: 8, memory: 8 }), 'low', 'Android Auto never guesses GPU capability from CPU/RAM');
  assert.equal(autoTierForDevice({ nativeAndroid: false, touch: false, cores: 4, memory: 2 }), 'high', 'Desktop remains high');
  assert.equal(autoTierForDevice({ nativeAndroid: false, touch: true, cores: 4, memory: 2 }), 'low', 'Budget browser device remains low');
  assert.equal(autoTierForDevice({ nativeAndroid: false, touch: true, cores: 8, memory: 8 }), 'high', 'Capable non-native touch browser remains high');
  const low = tierCaps('low', true);
  assert.equal(low.shadows, false);
  assert.equal(low.contactShadows, false);
  assert.equal(low.post, false);
  assert.equal(low.maxDpr, 1);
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
