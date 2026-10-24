import { TimeFilter } from './collectors/time-filter.mjs';
import { CollectorRegistry } from './collectors/registry.mjs';
import { calculatePhysics } from './engine/physics.mjs';
import { calculateEquivalents } from './engine/equivalents.mjs';
import { getI18n } from './i18n/index.mjs';
import { renderAsciiReceipt } from './formatters/ascii-receipt.mjs';
import { renderSvgReceipt } from './formatters/svg-receipt.mjs';
import { renderHtmlTemplate } from './formatters/html-template.mjs';
import { renderRankingSvgReceipt } from './formatters/ranking-receipt.mjs';
import { startWebPreview } from './server/web-preview.mjs';

export {
  TimeFilter,
  CollectorRegistry,
  calculatePhysics,
  calculateEquivalents,
  getI18n,
  renderAsciiReceipt,
  renderSvgReceipt,
  renderHtmlTemplate,
  renderRankingSvgReceipt,
  startWebPreview
};

/**
 * 执行 Vibe Carbon 完整数据结算流水线
 * @param {Object} [options={}]
 * @returns {Promise<Object>}
 */
export async function runVibeCarbon(options = {}) {
  // 1. 构建统一时间范围过滤器
  const timeFilter = new TimeFilter({
    all: options.all,
    days: options.days,
    since: options.since,
    until: options.until,
    year: options.year
  });

  // 2. 加载中英双语文案
  const i18n = getI18n(options.lang);

  // 3. 执行多源采集并去重
  const registry = new CollectorRegistry(options.customPaths);
  const regData = await registry.collectAll(timeFilter);

  // 4. 严谨物理与热力学核算
  const physics = calculatePhysics(regData.tokens);

  // 5. 极客与生活等价物折算
  const equivalents = calculateEquivalents(physics);

  return {
    registry: regData,
    physics,
    equivalents,
    i18n,
    timeFilter
  };
}
