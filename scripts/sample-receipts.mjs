// The site and npm examples use only these fictional, deterministic totals.
import { readFileSync, writeFileSync } from 'node:fs';
import { calculatePhysics } from '../src/engine/physics.mjs';
import { calculateEquivalents } from '../src/engine/equivalents.mjs';
import { getI18n } from '../src/i18n/index.mjs';
import { renderSvgReceipt } from '../src/formatters/svg-receipt.mjs';

const physics = calculatePhysics({ input: 30_420_000, output: 3_280_000, cacheRead: 21_600_000, cacheWrite: 920_000 });
const registry = {
  byApp: {
    codex: { total: 19_580_000, turns: 1536 },
    claude: { total: 12_300_000, turns: 811 },
    opencode: { total: 2_740_000, turns: 230 }
  },
  timeFilter: { labelZh: '2026 年度样票 · 模拟数据', label: '2026 sample · fictional data' }
};
for (const lang of ['zh', 'en']) {
  const file = new URL(`../leaderboard/public/sample-${lang}.svg`, import.meta.url);
  const svg = renderSvgReceipt({
    registry, physics, equivalents: calculateEquivalents(physics), i18n: getI18n(lang),
    printedAt: new Date(2026, 11, 12, 18, 20, 26)
  }) + '\n';
  if (process.argv.includes('--check')) {
    if (svg !== readFileSync(file, 'utf8').replace(/\r\n/g, '\n')) throw new Error('Run node scripts/sample-receipts.mjs');
  } else {
    writeFileSync(file, svg);
  }
}
