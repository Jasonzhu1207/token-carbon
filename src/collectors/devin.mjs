import path from 'node:path';
import fs from 'node:fs';
import { BaseCollector } from './base.mjs';

/**
 * 解析时间戳为毫秒级 epoch
 * @param {*} mCreatedAt - message_nodes.created_at (unix 秒、毫秒或 ISO 字符串)
 * @param {*} msgCreatedAt - chat_message.metadata.created_at (ISO 字符串)
 * @param {*} sCreatedAt - sessions.created_at (unix 秒)
 * @returns {number} epoch 毫秒
 */
export function resolveTimestamp(mCreatedAt, msgCreatedAt, sCreatedAt) {
  if (msgCreatedAt) {
    const t = Date.parse(msgCreatedAt);
    if (!Number.isNaN(t)) return t;
  }
  if (mCreatedAt !== null && mCreatedAt !== undefined) {
    const num = Number(mCreatedAt);
    if (!Number.isNaN(num) && num > 0) {
      return num < 10000000000 ? num * 1000 : num;
    }
    const t = Date.parse(String(mCreatedAt));
    if (!Number.isNaN(t)) return t;
  }
  if (sCreatedAt !== null && sCreatedAt !== undefined) {
    const num = Number(sCreatedAt);
    if (!Number.isNaN(num) && num > 0) {
      return num < 10000000000 ? num * 1000 : num;
    }
  }
  return Date.now();
}

/**
 * 采集器：Devin CLI / 桌面端 SQLite 数据库解析器
 * 默认路径：~/.local/share/devin/cli/sessions.db
 * 核心规则：
 * 1. 库为 SQLite + WAL 模式，以 readOnly: true 读取。SQLite 可创建 WAL 辅助文件。
 * 2. 只有 role === 'assistant' 的消息包含 metrics (input_tokens, output_tokens, cache_read_tokens 等)。
 * 3. input_tokens 为单次请求完整上下文，cache_read_tokens 常为 null (按 0 处理)。
 * 4. 默认统计包括子代理在内的全部实际 LLM 调用 token；可选 mainChainOnly 仅沿 main_chain_id 统计主链。
 */
export class DevinCollector extends BaseCollector {
  /**
   * @param {string|null} [customDbPath=null]
   * @param {Object} [options={}]
   * @param {boolean} [options.mainChainOnly=false]
   */
  constructor(customDbPath = null, options = {}) {
    super('devin');
    this.mainChainOnly = Boolean(options.mainChainOnly);
    this.dbPath = this.resolveDbPath(customDbPath);
  }

  /**
   * 跨平台推断 Devin sessions.db 路径
   * @param {string|null} customPath
   * @returns {string}
   */
  resolveDbPath(customPath) {
    if (customPath) {
      try {
        if (fs.existsSync(customPath)) {
          const stat = fs.statSync(customPath);
          if (stat.isDirectory()) {
            return path.join(customPath, 'sessions.db');
          }
        }
      } catch {}
      return customPath;
    }

    if (process.env.DEVIN_HOME) {
      const p1 = path.join(process.env.DEVIN_HOME, 'cli', 'sessions.db');
      if (this.exists(p1)) return p1;
      const p2 = path.join(process.env.DEVIN_HOME, 'sessions.db');
      if (this.exists(p2)) return p2;
    }

    const candidates = [
      // Linux / macOS / Unix 标准 XDG 路径
      path.join(this.home, '.local', 'share', 'devin', 'cli', 'sessions.db'),
      // Windows 常见 AppData 路径
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'devin', 'cli', 'sessions.db') : null,
      process.env.APPDATA ? path.join(process.env.APPDATA, 'devin', 'cli', 'sessions.db') : null,
      // 备选路径
      path.join(this.home, '.devin', 'cli', 'sessions.db'),
      path.join(this.home, '.devin', 'sessions.db')
    ].filter(Boolean);

    for (const cand of candidates) {
      if (this.exists(cand)) return cand;
    }

    // 默认回退至 Linux/macOS 标准位置
    return path.join(this.home, '.local', 'share', 'devin', 'cli', 'sessions.db');
  }

  /**
   * 采集并计算 Devin 本地 token 用量
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   * @param {Object} [options={}]
   * @param {boolean} [options.mainChainOnly]
   * @returns {Promise<{ name: string, exists: boolean, records: Array, tokens: Object, costs?: Object, error?: string }>}
   */
  async collect(timeFilter, options = {}) {
    const mainChainOnly = options.mainChainOnly !== undefined ? Boolean(options.mainChainOnly) : this.mainChainOnly;

    const emptyResult = {
      name: 'devin',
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

      // 验证核心表结构
      const tables = new Set(
        db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
      );
      if (!tables.has('message_nodes') || !tables.has('sessions')) {
        db.close();
        return { ...emptyResult, exists: true, error: 'unsupported_schema' };
      }

      // 自适应检测字段名，防止小版本字段重命名
      const nodeCols = new Set(db.prepare('PRAGMA table_info(message_nodes)').all().map((c) => c.name));
      const sessCols = new Set(db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name));

      const idCol = nodeCols.has('node_id') ? 'm.node_id' : (nodeCols.has('id') ? 'm.id' : 'm.rowid');
      const sessIdCol = nodeCols.has('session_id') ? 'm.session_id' : 's.id';
      const mCreatedAtCol = nodeCols.has('created_at') ? 'm.created_at' : 'NULL';
      const chatMsgCol = nodeCols.has('chat_message') ? 'm.chat_message' : 'm.data';

      const sModelCol = sessCols.has('model') ? 's.model' : 'NULL';
      const sCreatedAtCol = sessCols.has('created_at') ? 's.created_at' : 'NULL';

      // 若指定仅采集主链：递归追溯 main_chain_id 的上级节点
      let mainChainNodeIds = null;
      if (mainChainOnly && sessCols.has('main_chain_id') && nodeCols.has('parent_node_id')) {
        mainChainNodeIds = new Set();
        const rawNodeId = nodeCols.has('node_id') ? 'node_id' : 'id';
        const parentRows = db.prepare(`SELECT ${rawNodeId} AS id, parent_node_id FROM message_nodes`).all();
        const parentMap = new Map();
        for (const pr of parentRows) {
          if (pr.id) parentMap.set(pr.id, pr.parent_node_id);
        }

        const chainRows = db.prepare('SELECT main_chain_id FROM sessions WHERE main_chain_id IS NOT NULL').all();
        for (const cr of chainRows) {
          let curr = cr.main_chain_id;
          const visited = new Set();
          while (curr && !visited.has(curr)) {
            visited.add(curr);
            mainChainNodeIds.add(curr);
            curr = parentMap.get(curr);
          }
        }
      }

      // 执行高性能 SQL，直接在 SQLite 内完成 assistant 角色与 metrics 字段提取
      const sql = `
        SELECT
          ${idCol} AS node_id,
          ${sessIdCol} AS session_id,
          ${mCreatedAtCol} AS m_created_at,
          ${sModelCol} AS s_model,
          ${sCreatedAtCol} AS s_created_at,
          json_extract(${chatMsgCol}, '$.metadata.metrics.input_tokens') AS input_tokens,
          json_extract(${chatMsgCol}, '$.metadata.metrics.output_tokens') AS output_tokens,
          json_extract(${chatMsgCol}, '$.metadata.metrics.cache_read_tokens') AS cache_read_tokens,
          json_extract(${chatMsgCol}, '$.metadata.metrics.cache_creation_tokens') AS cache_creation_tokens,
          json_extract(${chatMsgCol}, '$.metadata.created_at') AS msg_created_at,
          json_extract(${chatMsgCol}, '$.message_id') AS message_id,
          json_extract(${chatMsgCol}, '$.model') AS msg_model
        FROM message_nodes m
        JOIN sessions s ON s.id = ${sessIdCol}
        WHERE json_valid(${chatMsgCol}) AND json_extract(${chatMsgCol}, '$.role') = 'assistant'
      `;

      const rows = this.rows(db, sql);
      const records = [];
      const seen = new Set();
      const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

      for (const row of rows) {
        if (row.input_tokens === null && row.output_tokens === null) continue;

        if (mainChainNodeIds && !mainChainNodeIds.has(row.node_id)) {
          continue;
        }

        const timestamp = resolveTimestamp(row.m_created_at, row.msg_created_at, row.s_created_at);
        if (!timeFilter.includes(timestamp)) continue;

        const dedupeKey = String(row.message_id || row.node_id || `${row.session_id}:${seen.size}`);
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const inp = Number(row.input_tokens) || 0;
        const out = Number(row.output_tokens) || 0;
        const cRead = Number(row.cache_read_tokens) || 0;
        const cWrite = Number(row.cache_creation_tokens) || 0;

        if (inp + out + cRead + cWrite === 0) continue;

        const totalInp = inp >= cRead ? inp : (inp + cRead);
        const totalTok = totalInp + cWrite + out;

        tokens.input += totalInp;
        tokens.output += out;
        tokens.cacheRead += cRead;
        tokens.cacheWrite += cWrite;
        tokens.total += totalTok;

        records.push({
          source: 'devin',
          appType: 'devin',
          id: dedupeKey,
          sessionId: row.session_id,
          timestamp,
          model: row.msg_model || row.s_model || 'devin',
          tokens: {
            input: totalInp,
            output: out,
            cacheRead: cRead,
            cacheWrite: cWrite,
            total: totalTok
          }
        });
      }

      // 读取 sessions 表中的已计费金额汇总 (如有)
      let totalCreditCost = 0;
      let totalAcuCost = 0;
      if (sessCols.has('metadata')) {
        const metaRows = db.prepare('SELECT metadata FROM sessions WHERE metadata IS NOT NULL').all();
        for (const mr of metaRows) {
          try {
            const parsed = JSON.parse(mr.metadata);
            if (parsed.total_credit_cost) totalCreditCost += Number(parsed.total_credit_cost) || 0;
            if (parsed.total_acu_cost) totalAcuCost += Number(parsed.total_acu_cost) || 0;
          } catch {}
        }
      }

      db.close();

      return {
        name: 'devin',
        exists: true,
        records,
        tokens,
        costs: {
          credit: totalCreditCost,
          acu: totalAcuCost
        }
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
