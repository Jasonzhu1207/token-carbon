/**
 * Project assumptions for a comparable, illustrative estimate. Neither provider
 * measurements nor an industry average. See the method and units in the README.
 */

export const CONSTANTS = {
  // 单 Token 功耗常数 (Wh / 1000 tokens)
  K_IN_WH_PER_1K: 0.50,         // 输入 Prompt: 0.50 Wh / 1k (0.00050 Wh/token)
  K_OUT_WH_PER_1K: 3.00,        // 输出 Completion: 3.00 Wh / 1k (0.00300 Wh/token, 假设为未缓存输入的 6 倍)
  K_CACHE_READ_WH_PER_1K: 0.08, // KV Cache 命中读取: 0.08 Wh / 1k (0.00008 Wh/token, 估算)
  K_CACHE_WRITE_WH_PER_1K: 0.55,// KV Cache 写入序列化: 0.55 Wh / 1k (0.00055 Wh/token)

  // 数据中心环境物理量
  PUE: 1.20,                    // 设施耗电乘数 (PUE = 1.20)
  CARBON_INTENSITY_G_PER_KWH: 410, // 假设电网碳强度 (410 g CO2e / kWh)
  JOULES_PER_KWH: 3_600_000,    // 1 kWh = 3.6 MJ
  KCAL_PER_KWH: 860.421,        // 1 kWh = 860.421 kcal
};

/**
 * 估算 AI 推理的能量与碳足迹
 * @param {Object} tokens
 * @param {number} tokens.input - 总输入 Token (含缓存)
 * @param {number} tokens.output - 输出 Token
 * @param {number} [tokens.cacheRead=0] - 命中读取 Token
 * @param {number} [tokens.cacheWrite=0] - 写入缓存 Token
 * @returns {Object} 物理能耗指标
 */
export function calculatePhysics({ input = 0, output = 0, cacheRead = 0, cacheWrite = 0 }) {
  // 未命中的实际需全量计算的 prefill 输入 token
  const uncachedInput = Math.max(0, input - cacheRead);

  // 1. IT 芯片耗电 (Wh)
  const itEnergyWh = (
    uncachedInput * (CONSTANTS.K_IN_WH_PER_1K / 1000) +
    output * (CONSTANTS.K_OUT_WH_PER_1K / 1000) +
    cacheRead * (CONSTANTS.K_CACHE_READ_WH_PER_1K / 1000) +
    cacheWrite * (CONSTANTS.K_CACHE_WRITE_WH_PER_1K / 1000)
  );

  // 转换为 kWh
  const itEnergyKwh = itEnergyWh / 1000;

  // 2. 设施总能耗 (含空调、水冷、变压器损耗，PUE=1.20)
  const facilityEnergyKwh = itEnergyKwh * CONSTANTS.PUE;

  // 3. 热力学第一定律：耗散焦耳热排放
  const joules = facilityEnergyKwh * CONSTANTS.JOULES_PER_KWH;
  const megaJoules = joules / 1_000_000;
  const kcal = facilityEnergyKwh * CONSTANTS.KCAL_PER_KWH;

  // 4. 碳排放当量
  const carbonGrams = facilityEnergyKwh * CONSTANTS.CARBON_INTENSITY_G_PER_KWH;
  const carbonKg = carbonGrams / 1000;

  // 5. KV Cache 节约能耗 (相比冷启动重算)
  const cacheSavedWh = (cacheRead * ((CONSTANTS.K_IN_WH_PER_1K - CONSTANTS.K_CACHE_READ_WH_PER_1K) / 1000));
  const cacheSavedKwh = (cacheSavedWh / 1000) * CONSTANTS.PUE;
  const cacheSavedCarbonKg = (cacheSavedKwh * CONSTANTS.CARBON_INTENSITY_G_PER_KWH) / 1000;

  return {
    tokens: {
      input,
      output,
      cacheRead,
      cacheWrite,
      uncachedInput,
      total: input + cacheWrite + output
    },
    energy: {
      itWh: itEnergyWh,
      itKwh: itEnergyKwh,
      facilityKwh: facilityEnergyKwh,
      joules,
      megaJoules,
      kcal
    },
    carbon: {
      grams: carbonGrams,
      kg: carbonKg
    },
    savings: {
      kwh: Math.max(0, cacheSavedKwh),
      carbonKg: Math.max(0, cacheSavedCarbonKg)
    }
  };
}
