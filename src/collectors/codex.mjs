import path from 'node:path';
import fs from 'node:fs';
import readline from 'node:readline';
import { BaseCollector } from './base.mjs';

/**
 * 采集器：Codex 本地会话日志解析器
 * 路径：~/.codex/sessions/** 与 ~/.codex/archived_sessions/*.jsonl
 * 核心规则：
 * 1. 优先读取 event_msg.payload.info.last_token_usage
 * 2. 对同一轮次的前后重复 token_count 做连续去重
 * 3. 支持排重已在 CC-Switch 登记的 sessionId
 */
export class CodexCollector extends BaseCollector {
  constructor(customBaseDir = null) {
    super('codex');
    this.baseDir = customBaseDir || path.join(this.home, '.codex');
  }

  /**
   * 从文件名中抽取 sessionId
   * @param {string} filePath
   * @returns {string|null}
   */
  extractSessionId(filePath) {
    const match = filePath.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    return match ? match[1].toLowerCase() : null;
  }

  /**
   * 解析单份 Codex jsonl 会话文件
   * @param {string} filePath
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   * @returns {Promise<{ records: Array, tokens: Object }>}
   */
  async parseSessionFile(filePath, timeFilter) {
    const records = [];
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    const sessionId = this.extractSessionId(filePath);

    let fileStat = null;
    try {
      fileStat = fs.statSync(filePath);
    } catch {}

    let stream;
    try {
      stream = fs.createReadStream(filePath, { encoding: 'utf8' });
    } catch {
      return { records, tokens };
    }

    const rl = readline.createInterface({
      input: stream,
      crlfDelay: Infinity
    });

    let prevUsageKey = null;

    for await (const line of rl) {
      if (!line || !line.includes('token_count')) continue;
      try {
        const obj = JSON.parse(line);
        if (
          obj.type === 'event_msg' &&
          obj.payload?.type === 'token_count' &&
          obj.payload.info?.last_token_usage
        ) {
          const u = obj.payload.info.last_token_usage;
          const inp = Number(u.input_tokens) || 0;
          const out = Number(u.output_tokens) || 0;
          const cRead = Number(u.cached_input_tokens) || 0;
          const cWrite = Number(u.cache_write_input_tokens) || 0;
          const tot = Number(u.total_tokens) || (inp + out);

          // 忽略全为 0 的空事件
          if (inp === 0 && out === 0 && cRead === 0 && tot === 0) continue;

          // 连续相同 token_count 去重 (Codex 在步骤前后各 emit 一次)
          const key = `${inp}:${out}:${cRead}:${cWrite}`;
          if (key === prevUsageKey) continue;
          prevUsageKey = key;

          const parsedTime = obj.timestamp ? Date.parse(obj.timestamp) : null;
          const timestamp = (parsedTime && !Number.isNaN(parsedTime)) ? parsedTime : (fileStat ? fileStat.mtimeMs : Date.now());
          if (!timeFilter.includes(timestamp)) {
            continue;
          }

          const totalInp = inp >= cRead ? inp : (inp + cRead);
          const totalTok = totalInp + out;

          tokens.input += totalInp;
          tokens.output += out;
          tokens.cacheRead += cRead;
          tokens.cacheWrite += cWrite;
          tokens.total += totalTok;

          records.push({
            source: 'codex',
            appType: 'codex',
            id: `${sessionId || 'codex'}:${obj.ordinal || records.length}`,
            sessionId,
            timestamp,
            model: 'codex',
            tokens: {
              input: totalInp,
              output: out,
              cacheRead: cRead,
              cacheWrite: cWrite,
              total: totalTok
            }
          });
        }
      } catch {
        // 忽略单行损坏 JSON
      }
    }

    return { records, tokens };
  }

  /**
   * 采集所有 Codex 会话
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   * @param {Set<string>} [excludedSessionIds=new Set()] - 需排除的已由 CC-Switch 记录的 sessionId
   */
  async collect(timeFilter, excludedSessionIds = new Set()) {
    const emptyResult = {
      name: 'codex',
      exists: false,
      records: [],
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    };

    if (!this.exists(this.baseDir)) {
      return emptyResult;
    }

    const sessionsDir = path.join(this.baseDir, 'sessions');
    const archivedDir = path.join(this.baseDir, 'archived_sessions');

    const files = [
      ...this.findFilesSafe(sessionsDir, '.jsonl'),
      ...this.findFilesSafe(archivedDir, '.jsonl')
    ];

    const records = [];
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

    for (const file of files) {
      const sessionId = this.extractSessionId(file);
      if (sessionId && excludedSessionIds.has(sessionId)) {
        // 该会话已由 CC-Switch 记录，跳过避免重复计算
        continue;
      }

      let fileStat = null;
      try {
        fileStat = fs.statSync(file);
      } catch {}

      if (timeFilter.since && fileStat && fileStat.mtimeMs < timeFilter.since.getTime()) {
        continue;
      }

      const res = await this.parseSessionFile(file, timeFilter);
      records.push(...res.records);
      tokens.input += res.tokens.input;
      tokens.output += res.tokens.output;
      tokens.cacheRead += res.tokens.cacheRead;
      tokens.cacheWrite += res.tokens.cacheWrite;
      tokens.total += res.tokens.total;
    }

    return {
      name: 'codex',
      exists: files.length > 0,
      fileCount: files.length,
      records,
      tokens
    };
  }
}
