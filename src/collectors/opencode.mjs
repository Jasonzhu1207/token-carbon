import path from 'node:path';
import { BaseCollector } from './base.mjs';

/**
 * 采集器：OpenCode SQLite 数据库解析器
 * 路径：~/.local/share/opencode/opencode.db
 * 核心规则：
 * message 表无独立 role 列，需解析 JSON 字段 data 中的 role === 'assistant'
 */
export class OpenCodeCollector extends BaseCollector {
  constructor(customDbPath = null) {
    super('opencode');
    this.dbPath = customDbPath || path.join(this.home, '.local', 'share', 'opencode', 'opencode.db');
  }

  async collect(timeFilter) {
    const emptyResult = {
      name: 'opencode',
      exists: false,
      records: [],
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    };

    if (!this.exists(this.dbPath)) {
      return emptyResult;
    }

    let DatabaseSync;
    try {
      ({ DatabaseSync } = await import('node:sqlite'));
    } catch {
      return { ...emptyResult, exists: true, error: 'node:sqlite requires Node 22.15+' };
    }

    let db;
    try {
      db = new DatabaseSync(this.dbPath, { readOnly: true });
      const hasTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='message'").get();
      if (!hasTable) {
        db.close();
        return { ...emptyResult, exists: true, error: 'unsupported_schema' };
      }

      const { clause, params } = timeFilter.getSqlMsFilter('time_created');
      const sql = `
        SELECT id, time_created, data
        FROM message
        WHERE ${clause} AND json_valid(data) AND json_extract(data, '$.role') = 'assistant'
      `;

      const rows = this.rows(db, sql, ...params);
      const records = [];
      const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

      for (const row of rows) {
        try {
          const d = JSON.parse(row.data);
          if (d.role !== 'assistant' || !d.tokens) continue;

          const inp = Number(d.tokens.input) || 0;
          const out = Number(d.tokens.output) || 0;
          const cRead = Number(d.tokens.cache?.read) || 0;
          const cWrite = Number(d.tokens.cache?.write) || 0;
          const reasoning = Number(d.tokens.reasoning) || 0;
          const timestamp = Number(row.time_created) || d.time?.created || Date.now();

          const totalInp = inp + cRead;
          const totalOut = out + reasoning;
          const totalTok = totalInp + cWrite + totalOut;

          tokens.input += totalInp;
          tokens.output += totalOut;
          tokens.cacheRead += cRead;
          tokens.cacheWrite += cWrite;
          tokens.total += totalTok;

          records.push({
            source: 'opencode',
            appType: 'opencode',
            id: row.id,
            timestamp,
            model: d.modelID || 'opencode',
            tokens: {
              input: totalInp,
              output: totalOut,
              cacheRead: cRead,
              cacheWrite: cWrite,
              total: totalTok
            }
          });
        } catch {
          // 忽略破损 JSON
        }
      }

      db.close();

      return {
        name: 'opencode',
        exists: true,
        records,
        tokens
      };
    } catch (err) {
      if (db) {
        try { db.close(); } catch {}
      }
      return {
        ...emptyResult, exists: true,
        error: 'read_error'
      };
    }
  }
}
