import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BaseCollector } from './base.mjs';

/**
 * 采集器：CC-Switch SQLite 代理日志读取器
 * 路径：~/.cc-switch/cc-switch.db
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
      sessionIds: new Set(),
      appTypes: new Set(),
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    };

    if (!this.exists(this.dbPath)) {
      return emptyResult;
    }

    let db;
    try {
      db = new DatabaseSync(this.dbPath, { readOnly: true });
      // 检查 proxy_request_logs 表是否存在
      const hasTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='proxy_request_logs'").get();
      if (!hasTable) {
        db.close();
        return emptyResult;
      }

      const { clause, params } = timeFilter.getSqlSecondsFilter('created_at');
      const sql = `
        SELECT request_id, app_type, model, input_tokens, output_tokens,
               cache_read_tokens, cache_creation_tokens, created_at, session_id
        FROM proxy_request_logs
        WHERE ${clause}
      `;

      const rows = db.prepare(sql).all(...params);
      const records = [];
      const sessionIds = new Set();
      const appTypes = new Set();
      const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

      for (const row of rows) {
        const inp = Number(row.input_tokens) || 0;
        const out = Number(row.output_tokens) || 0;
        const cRead = Number(row.cache_read_tokens) || 0;
        const cWrite = Number(row.cache_creation_tokens) || 0;
        const epochMs = (Number(row.created_at) || 0) * 1000;

        if (row.session_id) {
          sessionIds.add(row.session_id);
        }
        if (row.app_type) {
          appTypes.add(row.app_type.toLowerCase());
        }

        const totalInp = inp >= cRead ? inp : (inp + cRead);
        const totalTok = totalInp + out;

        tokens.input += totalInp;
        tokens.output += out;
        tokens.cacheRead += cRead;
        tokens.cacheWrite += cWrite;
        tokens.total += totalTok;

        records.push({
          source: 'cc-switch',
          appType: row.app_type || 'unknown',
          id: row.request_id,
          sessionId: row.session_id || null,
          timestamp: epochMs,
          model: row.model || 'unknown',
          tokens: {
            input: totalInp,
            output: out,
            cacheRead: cRead,
            cacheWrite: cWrite,
            total: totalTok
          }
        });
      }

      db.close();

      return {
        name: 'cc-switch',
        exists: true,
        records,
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
