import path from 'node:path';
import fs from 'node:fs';
import readline from 'node:readline';
import { BaseCollector } from './base.mjs';

/**
 * 采集器：Grok Build 本地会话解析器
 * 路径：$GROK_HOME 或 ~/.grok 下的 {sessions,archived_sessions}/<编码后的 cwd>/<会话 id>/updates.jsonl
 * 核心规则：
 * 1. 只认 method === '_x.ai/session/update' 且 sessionUpdate === 'turn_completed' 的事件,
 *    它的 usage 是这一轮 (一次用户提问) 的独立总量, 不是会话累计, 逐条相加即可
 * 2. inputTokens 已包含 cachedReadTokens; reasoningTokens 包含在 outputTokens 里
 * 3. 归档和活跃目录里可能有同一会话的两份, 按 会话 id + prompt_id 去重
 * 4. 已被 CC-Switch 记录的会话跳过, 避免重复计算
 */
export class GrokCollector extends BaseCollector {
  constructor(customBaseDir = null) {
    super('grok');
    this.baseDir = customBaseDir || process.env.GROK_HOME || path.join(this.home, '.grok');
  }

  /**
   * 解析单份 updates.jsonl
   * @param {string} filePath
   * @param {string} sessionId
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   * @param {Set<string>} seen - 跨文件去重键
   */
  async parseUpdatesFile(filePath, sessionId, timeFilter, seen) {
    const records = [];
    let stream;
    try {
      stream = fs.createReadStream(filePath, { encoding: 'utf8' });
    } catch {
      this.readError = true;
      return records;
    }
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    let idx = 0;

    try {
      for await (const line of rl) {
        if (!line.includes('turn_completed') && !line.includes('"usage"')) continue;
        let rec;
        try {
          rec = JSON.parse(line);
        } catch {
          continue;
        }
        if (rec.method !== '_x.ai/session/update') continue;
        const update = rec.params?.update;
        // 字段缺失时放行, 但显式标成别的类型 (如中途快照) 的不算, 否则会和轮末事件重复
        if (update?.sessionUpdate && update.sessionUpdate !== 'turn_completed') continue;
        const usage = update?.usage;
        if (!usage || typeof usage !== 'object') continue;

        const timestamp = typeof rec.timestamp === 'string' ? Date.parse(rec.timestamp) : Number(rec.timestamp);
        if (!Number.isFinite(timestamp) || !timeFilter.includes(timestamp)) continue;

        const key = `${sessionId}:${update.prompt_id || 'idx' + idx}`;
        idx++;
        if (seen.has(key)) continue;
        seen.add(key);

        // 有 modelUsage 时按模型求和 (顶层值可能缺失), 记用量最大的模型名
        let inp = 0;
        let out = 0;
        let cRead = 0;
        let model = 'grok';
        const perModel = usage.modelUsage && typeof usage.modelUsage === 'object' ? Object.entries(usage.modelUsage) : [];
        if (perModel.length) {
          let top = -1;
          for (const [name, c] of perModel) {
            const i = Number(c?.inputTokens) || 0;
            const o = Number(c?.outputTokens) || 0;
            inp += i;
            out += o;
            cRead += Number(c?.cachedReadTokens) || 0;
            if (i + o > top) {
              top = i + o;
              model = name;
            }
          }
        } else {
          inp = Number(usage.inputTokens) || 0;
          out = Number(usage.outputTokens) || 0;
          cRead = Number(usage.cachedReadTokens) || 0;
        }
        if (inp + out === 0) continue;

        const totalInp = inp >= cRead ? inp : inp + cRead;
        records.push({
          source: 'grok',
          appType: 'grok',
          id: key,
          sessionId,
          timestamp: timestamp < 10000000000 ? timestamp * 1000 : timestamp,
          model,
          tokens: { input: totalInp, output: out, cacheRead: cRead, cacheWrite: 0, total: totalInp + out }
        });
      }
    } catch {
      this.readError = true;
    } finally {
      rl.close();
      stream.destroy();
    }
    return records;
  }

  /**
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   * @param {Set<string>} [excludedSessionIds] - 已由 CC-Switch 记录的会话
   */
  async collect(timeFilter, excludedSessionIds = new Set()) {
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    if (!this.exists(this.baseDir)) {
      return { name: 'grok', exists: false, records: [], tokens };
    }

    const files = [
      ...this.findFilesSafe(path.join(this.baseDir, 'sessions'), 'updates.jsonl'),
      ...this.findFilesSafe(path.join(this.baseDir, 'archived_sessions'), 'updates.jsonl')
    ].filter((f) => path.basename(f) === 'updates.jsonl');

    const records = [];
    const seen = new Set();
    for (const file of files) {
      const sessionId = path.basename(path.dirname(file));
      if (excludedSessionIds.has(sessionId)) continue;

      if (timeFilter.since) {
        try {
          if (fs.statSync(file).mtimeMs < timeFilter.since.getTime()) continue;
        } catch {
          this.readError = true;
          continue;
        }
      }

      const res = await this.parseUpdatesFile(file, sessionId, timeFilter, seen);
      for (const r of res) {
        records.push(r);
        tokens.input += r.tokens.input;
        tokens.output += r.tokens.output;
        tokens.cacheRead += r.tokens.cacheRead;
        tokens.total += r.tokens.total;
      }
    }

    return { name: 'grok', exists: true, fileCount: files.length, records, tokens };
  }
}
