import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePhysics, CONSTANTS } from '../src/engine/physics.mjs';

test('Physics - Zero tokens should produce zero energy and zero carbon', () => {
  const result = calculatePhysics({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  assert.equal(result.energy.itWh, 0);
  assert.equal(result.energy.facilityKwh, 0);
  assert.equal(result.energy.joules, 0);
  assert.equal(result.carbon.kg, 0);
  assert.equal(result.savings.kwh, 0);
});

test('Physics - Prefill and Decode energy benchmarks', () => {
  // 1,000 input tokens = 0.50 Wh
  const resIn = calculatePhysics({ input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 });
  assert.equal(resIn.energy.itWh, 0.50);
  assert.equal(resIn.energy.itKwh, 0.0005);
  assert.equal(resIn.energy.facilityKwh, 0.0005 * 1.20);

  // 1,000 output tokens = 3.00 Wh (6x input)
  const resOut = calculatePhysics({ input: 0, output: 1000, cacheRead: 0, cacheWrite: 0 });
  assert.equal(resOut.energy.itWh, 3.00);
  assert.equal(resOut.energy.itKwh, 0.003);
  assert.equal(resOut.energy.facilityKwh, 0.003 * 1.20);
});

test('Physics - KV Cache Read Hit energy discount', () => {
  // 1,000 cache read tokens = 0.08 Wh
  const resCache = calculatePhysics({ input: 1000, output: 0, cacheRead: 1000, cacheWrite: 0 });
  assert.equal(resCache.energy.itWh, 0.08);
  assert.equal(resCache.tokens.uncachedInput, 0);
  assert.equal(resCache.tokens.cacheRead, 1000);

  // 节约电量对比：(0.50 - 0.08) Wh = 0.42 Wh = 0.00042 kWh * 1.2 PUE = 0.000504 kWh
  assert.ok(Math.abs(resCache.savings.kwh - 0.000504) < 1e-9);
});

test('Physics - Thermodynamic energy conservation', () => {
  const res = calculatePhysics({ input: 100_000, output: 20_000, cacheRead: 50_000, cacheWrite: 10_000 });
  
  // E_facility = E_it * 1.20
  assert.equal(res.energy.facilityKwh, res.energy.itKwh * CONSTANTS.PUE);

  // Joules = E_facility * 3,600,000
  assert.equal(res.energy.joules, res.energy.facilityKwh * 3_600_000);
  assert.equal(res.energy.megaJoules, res.energy.joules / 1_000_000);

  // Calories = E_facility * 860.421
  assert.equal(res.energy.kcal, res.energy.facilityKwh * 860.421);

  // Carbon = E_facility * 410 g/kWh
  assert.equal(res.carbon.grams, res.energy.facilityKwh * 410);
  assert.equal(res.carbon.kg, res.carbon.grams / 1000);
});
