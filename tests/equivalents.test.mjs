import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePhysics } from '../src/engine/physics.mjs';
import { calculateEquivalents, EQUIVALENT_FACTORS } from '../src/engine/equivalents.mjs';

test('Equivalents - Factor definitions consistency', () => {
  assert.equal(EQUIVALENT_FACTORS.KETTLE_KWH, 0.155);
  assert.equal(EQUIVALENT_FACTORS.CAR_G_PER_KM, 166.3);
  assert.equal(EQUIVALENT_FACTORS.A320_WHOLE_G_PER_METER, 9.04);
  assert.equal(EQUIVALENT_FACTORS.A320_PASSENGER_G_PER_KM, 60.0);
  assert.equal(EQUIVALENT_FACTORS.TREE_KG_PER_YEAR, 21.77);
  assert.equal(EQUIVALENT_FACTORS.PHONE_CHARGE_KWH, 0.0216);
});

test('Equivalents - Exact numerical conversions', () => {
  // 构造已知物理量：设施耗电 1.55 kWh
  const mockPhysics = {
    energy: { facilityKwh: 1.55 },
    carbon: { grams: 1663, kg: 1.663 },
    savings: { kwh: 0.5, carbonKg: 0.205 }
  };

  const eq = calculateEquivalents(mockPhysics);

  // 1.55 kWh / 0.155 = 10 壶水
  assert.equal(eq.kettles.formatted, '10.0');

  // 1663 g / 166.3 = 10 km 燃油车
  assert.equal(eq.carKm.formatted, '10.00');

  // 1663 g / 9.04 = 183.96 m 空客整机
  assert.ok(eq.a320.formattedWhole.includes('184.0 m') || eq.a320.formattedWhole.includes('183.96'));

  // 1663 g / 60.0 = 27.72 km 空客单客
  assert.equal(eq.a320.formattedPassenger, '27.72 km');

  // 1.55 kWh / 0.0216 = 72 次手机充电
  assert.equal(eq.phoneCharges.formatted, '72');
});
