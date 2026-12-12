/**
 * 趣味换算使用的固定场景假设，未计入生命周期排放。
 */

export const EQUIVALENT_FACTORS = {
  // 电水壶: 1.5L 水温 20℃ -> 100℃, 热效率 90%, 耗电 0.155 kWh / 壶
  KETTLE_KWH: 0.155,

  // 燃油车自驾: 百公里油耗 7.2L, 汽油 2.31 kg CO2/L, 每公里碳排 166.3g CO2
  CAR_G_PER_KM: 166.3,

  // 空客 A320:
  // 整机巡航油耗 2400 kg/h, 航油 3.16 kg CO2/kg, 整机 9040 g CO2/km (9.04 g/m)
  A320_WHOLE_G_PER_METER: 9.04,
  A320_WHOLE_KG_PER_KM: 9.04,
  // 150 名乘客均摊: 单客 60.0 g CO2/人·公里
  A320_PASSENGER_G_PER_KM: 60.0,

  // 树木年吸收量假设:
  // 每年净固碳 21.77 kg CO2 (59.64 g / 天)
  TREE_KG_PER_YEAR: 21.77,
  TREE_G_PER_DAY: 59.64,

  // 手机充满电: 4500mAh * 3.85V / 80% 效率 ≈ 0.0216 kWh / 次
  PHONE_CHARGE_KWH: 0.0216
};

/**
 * 计算生活化与极客等价物指标
 * @param {Object} physics - 来自 calculatePhysics 的结果
 * @returns {Object} 等价物数据
 */
export function calculateEquivalents(physics) {
  const { facilityKwh } = physics.energy;
  const { grams: carbonGrams, kg: carbonKg } = physics.carbon;

  const kettles = facilityKwh / EQUIVALENT_FACTORS.KETTLE_KWH;
  const carKm = carbonGrams / EQUIVALENT_FACTORS.CAR_G_PER_KM;

  const a320WholeMeters = carbonGrams / EQUIVALENT_FACTORS.A320_WHOLE_G_PER_METER;
  const a320WholeKm = carbonKg / EQUIVALENT_FACTORS.A320_WHOLE_KG_PER_KM;
  const a320PassengerKm = carbonGrams / EQUIVALENT_FACTORS.A320_PASSENGER_G_PER_KM;

  const treeYears = carbonKg / EQUIVALENT_FACTORS.TREE_KG_PER_YEAR;
  const treeDays = carbonGrams / EQUIVALENT_FACTORS.TREE_G_PER_DAY;

  const phoneCharges = facilityKwh / EQUIVALENT_FACTORS.PHONE_CHARGE_KWH;

  return {
    kettles: {
      value: kettles,
      formatted: kettles.toFixed(1)
    },
    carKm: {
      value: carKm,
      formatted: carKm.toFixed(2)
    },
    a320: {
      wholeMeters: a320WholeMeters,
      wholeKm: a320WholeKm,
      formattedWhole: a320WholeKm >= 1 ? `${a320WholeKm.toFixed(2)} km` : `${a320WholeMeters.toFixed(1)} m`,
      passengerKm: a320PassengerKm,
      formattedPassenger: `${a320PassengerKm.toFixed(2)} km`
    },
    trees: {
      treeYears,
      treeDays,
      formattedYears: treeYears.toFixed(3),
      formattedDays: treeDays.toFixed(1)
    },
    phoneCharges: {
      value: phoneCharges,
      formatted: Math.round(phoneCharges).toLocaleString('en-US')
    },
    savings: {
      kwh: physics.savings.kwh,
      formattedKwh: physics.savings.kwh.toFixed(3),
      carbonKg: physics.savings.carbonKg,
      formattedCarbonKg: physics.savings.carbonKg.toFixed(3)
    }
  };
}
