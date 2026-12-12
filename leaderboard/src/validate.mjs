/**
 * 提交内容校验。客户端的数字本来就是自报的, 这里只拦截畸形/溢出数据, 不做"防作弊阈值"。
 * 作弊处理靠人工删除 + banned 表。
 */

import { AGENT_KEYS } from '../../src/leaderboard/agents.mjs';

const WINDOW_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite', 'turns', 'activeDays'];
const MAX_TOKENS = 1e13;
const MAX_TURNS = 1e10;
const MAX_ACTIVE_DAYS_30D = 31;

function parseWindow(raw, name, maxActiveDays) {
  if (!raw || typeof raw !== 'object') return { error: `${name} missing` };
  const out = {};
  for (const f of WINDOW_FIELDS) {
    const v = raw[f];
    if (!Number.isSafeInteger(v) || v < 0) return { error: `${name}.${f} must be a non-negative integer` };
    const max = f === 'turns' ? MAX_TURNS : f === 'activeDays' ? maxActiveDays : MAX_TOKENS;
    if (v > max) return { error: `${name}.${f} out of range` };
    out[f] = v;
  }
  if (out.cacheRead > out.input) return { error: `${name}.cacheRead exceeds input` };
  if (out.activeDays > out.turns) return { error: `${name}.activeDays exceeds turns` };
  return { value: out };
}

/**
 * 各工具用量 { codex: { tokens, turns }, ... } -> 紧凑形式 { codex: [tokens, turns] }。
 * 只认白名单里的工具名, 其余键直接忽略 (新版客户端加了工具, 旧版服务端也不会报错)。
 * 各工具之和不能超过该窗口的总量。
 */
function parseAgentWindow(raw, name, win) {
  if (raw === undefined) return { value: {} };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: `agents.${name} invalid` };
  const out = {};
  let tokens = 0;
  let turns = 0;
  for (const key of AGENT_KEYS) {
    const s = raw[key];
    if (s === undefined) continue;
    if (!s || typeof s !== 'object' || !Number.isSafeInteger(s.tokens) || s.tokens < 0 || !Number.isSafeInteger(s.turns) || s.turns < 0) {
      return { error: `agents.${name}.${key} must hold non-negative integers` };
    }
    if (s.tokens === 0) continue;
    out[key] = [s.tokens, s.turns];
    tokens += s.tokens;
    turns += s.turns;
  }
  if (tokens > win.input + win.output + (win.cacheWrite || 0)) return { error: `agents.${name} tokens exceed the window total` };
  if (turns > win.turns) return { error: `agents.${name} turns exceed the window total` };
  return { value: out };
}

function parseAgents(raw, all, d30) {
  if (raw === undefined) return { value: null };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'agents invalid' };
  const a = parseAgentWindow(raw.all, 'all', all);
  if (a.error) return a;
  const d = parseAgentWindow(raw.d30, 'd30', d30);
  if (d.error) return d;
  for (const [key, [tokens, turns]] of Object.entries(d.value)) {
    const whole = a.value[key];
    if (!whole || tokens > whole[0] || turns > whole[1]) return { error: `agents.d30.${key} exceeds agents.all.${key}` };
  }
  return { value: { all: a.value, d30: d.value } };
}

/**
 * @param {any} body
 * @param {number} [season] UTC year accepted by this board
 * @returns {{ ok: true, all: Object, d30: Object, agents: Object|null } | { ok: false, error: string }}
 */
export function parseSubmission(body, season = new Date().getUTCFullYear()) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'invalid body' };
  const yearDays = new Date(Date.UTC(season, 1, 29)).getUTCMonth() === 1 ? 366 : 365;
  const all = parseWindow(body.all, 'all', yearDays);
  if (all.error) return { ok: false, error: all.error };
  if (all.value.input + all.value.output + all.value.cacheWrite === 0) return { ok: false, error: 'empty submission' };
  const d30 = parseWindow(body.d30, 'd30', MAX_ACTIVE_DAYS_30D);
  if (d30.error) return { ok: false, error: d30.error };
  for (const f of WINDOW_FIELDS) {
    if (d30.value[f] > all.value[f]) return { ok: false, error: `d30.${f} exceeds all.${f}` };
  }
  if (d30.value.input - d30.value.cacheRead > all.value.input - all.value.cacheRead) {
    return { ok: false, error: 'd30 uncached input exceeds all' };
  }
  const agents = parseAgents(body.agents, all.value, d30.value);
  if (agents.error) return { ok: false, error: agents.error };
  return { ok: true, all: all.value, d30: d30.value, agents: agents.value };
}

/** UTC 日期字符串 YYYY-MM-DD */
export function utcDay(nowSec) {
  return new Date(nowSec * 1000).toISOString().slice(0, 10);
}
