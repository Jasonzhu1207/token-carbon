/**
 * 工具人气榜 (tier list 形式): 按用过它的人数占比划档, 不看 token 总量 (少数重度用户会把总量带偏, 也容易刷)。
 * 聚合全部交给 D1 的 json_extract 一次扫表完成, Worker 里不解析任何用户行 (免费版 CPU 只有 10ms)。
 */
import { AGENT_KEYS } from '../../src/leaderboard/agents.mjs';

export const TIER_IDS = ['hang', 'top', 'ren', 'npc', 'la'];

// 占"该窗口内用过任一工具的人数"的最低比例; 都不够就是 la (页面上叫"冷门"/D)
const TIER_MIN_SHARE = [['hang', 0.4], ['top', 0.2], ['ren', 0.08], ['npc', 0.02]];

// 榜单窗口 -> 上传载荷里的窗口名
const WINDOWS = { all: 'all', '30d': 'd30' };

export function tierOf(share) {
  for (const [id, min] of TIER_MIN_SHARE) if (share >= min) return id;
  return 'la';
}

const tokensExpr = (w, key) => `COALESCE(json_extract(agents, '$.${w}.${key}[0]'), 0)`;
const turnsExpr = (w, key) => `COALESCE(json_extract(agents, '$.${w}.${key}[1]'), 0)`;

/** 单条聚合查询的 SELECT 列表。键名全部来自常量白名单, 不拼接任何用户输入。 */
export function tiersSelect() {
  const cols = [];
  for (const w of Object.values(WINDOWS)) {
    const filter = w === 'd30' ? ' FILTER (WHERE fresh)' : '';
    cols.push(`SUM((${AGENT_KEYS.map((k) => tokensExpr(w, k)).join(' + ')}) > 0)${filter} AS ${w}_n`);
    for (const k of AGENT_KEYS) {
      cols.push(`SUM(${tokensExpr(w, k)} > 0)${filter} AS ${w}_${k}_u`);
      cols.push(`SUM(${tokensExpr(w, k)})${filter} AS ${w}_${k}_t`);
      cols.push(`SUM(${turnsExpr(w, k)})${filter} AS ${w}_${k}_r`);
    }
  }
  return cols.join(', ');
}

const num = (v) => Number(v) || 0;
const round3 = (x) => Math.round(x * 1000) / 1000;

/** @param {Record<string, number|null>} row tiersSelect() 的查询结果 */
export function tiersFromRow(row, generatedAt) {
  const windows = {};
  for (const [board, w] of Object.entries(WINDOWS)) {
    const n = num(row[`${w}_n`]);
    const tools = AGENT_KEYS.map((key) => {
      const users = num(row[`${w}_${key}_u`]);
      const share = n ? users / n : 0;
      return { key, users, share: round3(share), tokens: num(row[`${w}_${key}_t`]), turns: num(row[`${w}_${key}_r`]), tier: tierOf(share) };
    });
    tools.sort((a, b) => b.users - a.users || b.tokens - a.tokens);
    windows[board] = { n, tools };
  }
  return { generatedAt, windows };
}
