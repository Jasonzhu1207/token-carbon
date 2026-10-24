import test from 'node:test';
import assert from 'node:assert/strict';
import { renderSvgReceipt } from '../src/formatters/svg-receipt.mjs';
import { renderAsciiReceipt } from '../src/formatters/ascii-receipt.mjs';
import { renderRankingSvgReceipt, wrapReceiptComment } from '../src/formatters/ranking-receipt.mjs';
import { calculatePhysics, CONSTANTS } from '../src/engine/physics.mjs';
import { calculateEquivalents } from '../src/engine/equivalents.mjs';
import { getI18n } from '../src/i18n/index.mjs';

test('Formatters - SvgReceipt renders cacheWrite row and calories row with exact energy conservation', () => {
  const i18n = getI18n('zh');
  const tokens = {
    input: 100_000,
    output: 20_000,
    cacheRead: 40_000,
    cacheWrite: 10_000
  };
  const physics = calculatePhysics(tokens);
  const equivalents = calculateEquivalents(physics);
  const registry = {
    timeFilter: { label: '2026', labelZh: '2026 年度' },
    byApp: { codex: { total: 130_000, turns: 15 } }
  };

  const svg = renderSvgReceipt({ registry, physics, equivalents, i18n });

  // 1. cacheWrite row is rendered
  assert.ok(svg.includes(i18n.t.table.cacheWrite), 'SVG must include cacheWrite row');
  assert.ok(svg.includes('10,000'), 'SVG must include cacheWrite token count');

  // 2. calories row is rendered
  assert.ok(svg.includes(i18n.t.physics.calories), 'SVG must include calories row');
  assert.ok(svg.includes(`${physics.energy.kcal.toFixed(1)} kcal`), 'SVG must include formatted kcal');

  // 3. Token total is conserved: uncachedInput (60k) + output (20k) + cacheRead (40k) + cacheWrite (10k) = 130k
  assert.equal(physics.tokens.total, 130_000);
  assert.ok(svg.includes('130,000 TOK'), 'SVG must display 130,000 TOK');

  // 4. Energy calculations use CONSTANTS
  const expectedInWh = (60_000 * CONSTANTS.K_IN_WH_PER_1K) / 1000; // 30 Wh
  const expectedOutWh = (20_000 * CONSTANTS.K_OUT_WH_PER_1K) / 1000; // 60 Wh
  const expectedReadWh = (40_000 * CONSTANTS.K_CACHE_READ_WH_PER_1K) / 1000; // 3.2 Wh
  const expectedWriteWh = (10_000 * CONSTANTS.K_CACHE_WRITE_WH_PER_1K) / 1000; // 5.5 Wh
  const expectedItWh = expectedInWh + expectedOutWh + expectedReadWh + expectedWriteWh;

  assert.equal(physics.energy.itWh, expectedItWh);
  assert.ok(svg.includes(`${expectedWriteWh.toFixed(1)} Wh`));
});

test('Formatters - AsciiReceipt renders cacheWrite row and calories row', () => {
  const i18n = getI18n('zh');
  const tokens = {
    input: 80_000,
    output: 15_000,
    cacheRead: 20_000,
    cacheWrite: 5_000
  };
  const physics = calculatePhysics(tokens);
  const equivalents = calculateEquivalents(physics);
  const registry = {
    timeFilter: { label: '2026', labelZh: '2026 年度' },
    byApp: { codex: { total: 100_000, turns: 10 } }
  };

  const ascii = renderAsciiReceipt({ registry, physics, equivalents, i18n }, { noColor: true });

  assert.ok(ascii.includes(i18n.t.table.cacheWrite), 'Ascii must include cacheWrite row');
  assert.ok(ascii.includes(i18n.t.physics.calories), 'Ascii must include calories row');
  assert.ok(ascii.includes(`${physics.energy.kcal.toFixed(1)} kcal`));
});

test('Formatters - RankingReceipt produces clean SVG matching tokencarbon.si without [object Object]', () => {
  const i18n = getI18n('zh');
  const physics = calculatePhysics({ input: 3_977_319_968, output: 25_269_704, cacheRead: 3_688_571_645, cacheWrite: 0 });
  const equivalents = calculateEquivalents(physics);
  const registry = {
    stats: { totalTurns: 33425 },
    byApp: { codex: { total: 1657641424, turns: 13551 } }
  };

  const svg = renderRankingSvgReceipt({
    physics,
    equivalents,
    registry,
    i18n,
    submission: {
      login: 'Jasonzhu1207',
      rank: { all: 1, d30: 1 },
      beat: { all: 99.9, d30: 100 },
      totalUsers: 1420
    }
  });

  // Must not have [object Object]
  assert.ok(!svg.includes('[object Object]'), 'SVG must never contain [object Object]');
  assert.ok(svg.includes(`烧开 ${equivalents.kettles.formatted} 壶水`), 'SVG must format kettles correctly');

  // Must format tokens cleanly with B suffix for billions
  assert.ok(svg.includes('B TOK') || svg.includes('3.98B'), 'SVG must format billions as B TOK');

  // Must have rect border matching tokencarbon.si
  assert.ok(svg.includes('<rect width="420"'), 'SVG width should be 420 like tokencarbon.si');
  assert.ok(svg.includes('stroke="#b9b4a8" stroke-width="1.5"'), 'SVG border stroke should be 1.5');

  // Must not have ugly polygon triangles
  assert.ok(!svg.includes('<polygon points='), 'SVG must not contain fake jagged polygon triangles');

  // Coder and Date
  assert.ok(svg.includes('@Jasonzhu1207'));
  assert.ok(svg.includes('CODER:'));
  assert.ok(svg.includes('DATE:'));

  // Comments must not have repetitive double quotes
  assert.ok(!svg.includes('""'), 'SVG must not have empty or duplicate quote marks');

  // Comment for heavy emitter must stay on a single line matching tokencarbon.si without orphan lines
  assert.ok(svg.includes('冷却塔都认识你了。项目能不能跑不知道，电表倒是一直在跑。'), 'Comment must not awkwardly split into orphan lines');

  // Font family must match tokencarbon.si
  assert.ok(svg.includes('font-family: ui-monospace, "SF Mono", Consolas, monospace;'));
});

test('Formatters - wrapReceiptComment balances lines and respects natural punctuation', () => {
  // 1. Single line comment does not wrap
  const single = wrapReceiptComment('电表基本没动。看来代码真是你自己写的。', 60);
  assert.equal(single.length, 1);
  assert.equal(single[0], '"电表基本没动。看来代码真是你自己写的。"');

  // 2. Heavy emitter comment (width 58) fits on a single line at maxWidth 60
  const heavy = wrapReceiptComment('冷却塔都认识你了。项目能不能跑不知道，电表倒是一直在跑。', 60);
  assert.equal(heavy.length, 1);
  assert.equal(heavy[0], '"冷却塔都认识你了。项目能不能跑不知道，电表倒是一直在跑。"');

  // 3. Multi-sentence comment splits cleanly at punctuation without mid-word breaking
  const multi = wrapReceiptComment('机房多开了一台空调，算你的。你写得最多的一行代码是「还是不对，再看看」。', 60);
  assert.equal(multi.length, 2);
  assert.equal(multi[0], '"机房多开了一台空调，算你的。');
  assert.equal(multi[1], '你写得最多的一行代码是「还是不对，再看看」。"');
});
