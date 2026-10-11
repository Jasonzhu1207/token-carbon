/**
 * 提交内容校验。客户端的数字本来就是自报的, 这里只拦截畸形/溢出数据, 不做"防作弊阈值"。
 * 作弊处理靠人工删除 + banned 表。
 */

const WINDOW_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite', 'turns', 'activeDays'];
const MAX_TOKENS = 1e13;
const MAX_TURNS = 1e10;
const MAX_ACTIVE_DAYS_ALL = 36600;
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
  return { value: out };
}

/**
 * @param {any} body
 * @returns {{ ok: true, all: Object, d30: Object } | { ok: false, error: string }}
 */
export function parseSubmission(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'invalid body' };
  const all = parseWindow(body.all, 'all', MAX_ACTIVE_DAYS_ALL);
  if (all.error) return { ok: false, error: all.error };
  const d30 = parseWindow(body.d30, 'd30', MAX_ACTIVE_DAYS_30D);
  if (d30.error) return { ok: false, error: d30.error };
  for (const f of WINDOW_FIELDS) {
    if (d30.value[f] > all.value[f]) return { ok: false, error: `d30.${f} exceeds all.${f}` };
  }
  return { ok: true, all: all.value, d30: d30.value };
}

/** UTC 日期字符串 YYYY-MM-DD */
export function utcDay(nowSec) {
  return new Date(nowSec * 1000).toISOString().slice(0, 10);
}
