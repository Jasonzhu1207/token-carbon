import path from 'node:path';
import { BaseCollector } from './base.mjs';

// 这几个工具的 input_tokens 本身已含缓存命中 (与 cc-switch 的 CACHE_INCLUSIVE_APP_TYPES 一致)
const CACHE_INCLUSIVE = new Set(['codex', 'gemini', 'grokbuild']);

/**
 * 换算成"总输入 = 未命中缓存的输入 + 缓存命中", 与其它采集器口径一致。
 * input_token_semantics: 2 = 只含新输入, 1 = 含缓存读写, 0 = 老数据 (含缓存读的工具按含缓存读算)
 */
function totalInput(app, inp, cRead, cWrite, semantics) {
  let fresh = inp;
  if (semantics === 2) fresh = inp;
  else if (semantics === 1 && CACHE_INCLUSIVE.has(app) && inp >= cRead + cWrite) fresh = inp - cRead - cWrite;
  else if (semantics !== 1 && semantics !== 2 && CACHE_INCLUSIVE.has(app) && inp >= cRead) fresh = inp - cRead;
  return fresh + cRead;
}

/**
 * 采集器：CC-Switch SQLite 代理日志读取器
 * 路径：~/.cc-switch/cc-switch.db
 * 1. proxy_request_logs: 最近一段时间的逐条明细
 * 2. usage_daily_rollups: cc-switch 会把较早的明细按天汇总进这张表再删掉明细, 只剩日期粒度;
 *    这部分单独返回 (rollups), 由注册中心按"工具 + 日期"和其它来源去重
 */
export class CcSwitchCollector extends BaseCollector {
  constructor(customDbPath = null) {
    super('cc-switch');
    this.dbPath = customDbPath || path.join(this.home, '.cc-switch', 'cc-switch.db');
  }

  /**
   * 采集 CC-Switch 中的代理请求记录
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   */
  async collect(timeFilter) {
    const emptyResult = {
      name: 'cc-switch',
      exists: false,
      records: [],
      rollups: [],
      sessionIds: new Set(),
      appTypes: new Set(),
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    };

    if (!this.exists(this.dbPath)) {
      return emptyResult;
    }

    let DatabaseSync;
    try {
      ({ DatabaseSync } = await import('node:sqlite'));
    } catch {
      return { ...emptyResult, error: 'node:sqlite requires Node 22.13+' };
    }

    let db;
    try {
      db = new DatabaseSync(this.dbPath, { readOnly: true });
      const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
      if (!tables.has('proxy_request_logs')) {
        db.close();
        return emptyResult;
      }
      const hasSemantics = (table) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === 'input_token_semantics');

      const { clause, params } = timeFilter.getSqlSecondsFilter('created_at');
      const sql = `
        SELECT request_id, app_type, model, input_tokens, output_tokens,
               cache_read_tokens, cache_creation_tokens, created_at, session_id,
               ${hasSemantics('proxy_request_logs') ? 'input_token_semantics' : 'NULL'} AS semantics
        FROM proxy_request_logs
        WHERE ${clause}
      `;

      const rows = db.prepare(sql).all(...params);
      const records = [];
      const sessionIds = new Set();
      const appTypes = new Set();
      const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

      for (const row of rows) {
        const app = (row.app_type || 'unknown').toLowerCase();
        const out = Number(row.output_tokens) || 0;
        const cRead = Number(row.cache_read_tokens) || 0;
        const cWrite = Number(row.cache_creation_tokens) || 0;
        const totalInp = totalInput(app, Number(row.input_tokens) || 0, cRead, cWrite, row.semantics);
        const totalTok = totalInp + cWrite + out;

        if (row.session_id) sessionIds.add(row.session_id);
        appTypes.add(app);

        tokens.input += totalInp;
        tokens.output += out;
        tokens.cacheRead += cRead;
        tokens.cacheWrite += cWrite;
        tokens.total += totalTok;

        records.push({
          source: 'cc-switch',
          appType: app,
          id: row.request_id,
          sessionId: row.session_id || null,
          timestamp: (Number(row.created_at) || 0) * 1000,
          model: row.model || 'unknown',
          tokens: { input: totalInp, output: out, cacheRead: cRead, cacheWrite: cWrite, total: totalTok }
        });
      }

      // 按天汇总的早期用量: 一行代表某天某工具某模型的 request_count 次请求, 时间记成当地中午
      const rollups = [];
      if (tables.has('usage_daily_rollups')) {
        const rollRows = db.prepare(`
          SELECT date, app_type, model, request_count, input_tokens, output_tokens,
                 cache_read_tokens, cache_creation_tokens,
                 ${hasSemantics('usage_daily_rollups') ? 'input_token_semantics' : 'NULL'} AS semantics
          FROM usage_daily_rollups
        `).all();
        for (const row of rollRows) {
          const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(row.date || '');
          if (!m) continue;
          const timestamp = new Date(+m[1], +m[2] - 1, +m[3], 12).getTime();
          if (!timeFilter.includes(timestamp)) continue;
          const app = (row.app_type || 'unknown').toLowerCase();
          const out = Number(row.output_tokens) || 0;
          const cRead = Number(row.cache_read_tokens) || 0;
          const cWrite = Number(row.cache_creation_tokens) || 0;
          const totalInp = totalInput(app, Number(row.input_tokens) || 0, cRead, cWrite, row.semantics);
          const turns = Number(row.request_count) || 0;
          if (totalInp + cWrite + out === 0 && turns === 0) continue;
          rollups.push({
            source: 'cc-switch-rollup',
            appType: app,
            id: `rollup:${row.date}:${app}:${row.model}`,
            date: row.date,
            timestamp,
            turns,
            model: row.model || 'unknown',
            tokens: { input: totalInp, output: out, cacheRead: cRead, cacheWrite: cWrite, total: totalInp + cWrite + out }
          });
        }
      }

      db.close();

      return {
        name: 'cc-switch',
        exists: true,
        records,
        rollups,
        sessionIds,
        appTypes,
        tokens
      };
    } catch (err) {
      if (db) {
        try { db.close(); } catch {}
      }
      return {
        ...emptyResult,
        error: err.message
      };
    }
  }
}
