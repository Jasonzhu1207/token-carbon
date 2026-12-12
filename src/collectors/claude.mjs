import path from 'node:path';
import fs from 'node:fs';
import readline from 'node:readline';
import { BaseCollector } from './base.mjs';

/**
 * 采集器：Claude Code 日志解析器
 * 路径：~/.claude/projects/**
 * 核心规则：
 * 基于 message.id 唯一去重，防止 thinking 与 text 拆分日志造成数据虚高翻倍。
 */
export class ClaudeCollector extends BaseCollector {
  constructor(customBaseDir = null) {
    super('claude');
    this.baseDir = customBaseDir || path.join(this.home, '.claude');
  }

  async collect(timeFilter) {
    const emptyResult = {
      name: 'claude',
      exists: false,
      records: [],
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    };

    if (!this.exists(this.baseDir)) {
      return emptyResult;
    }

    const projectsDir = path.join(this.baseDir, 'projects');
    const sessionsDir = path.join(this.baseDir, 'sessions');

    const files = [
      ...this.findFilesSafe(projectsDir, '.jsonl'),
      ...this.findFilesSafe(sessionsDir, '.jsonl')
    ];

    if (files.length === 0) {
      return { ...emptyResult, exists: true };
    }

    let unreadable = 0;
    const bestEntries = new Map();

    for (const filePath of files) {
      let fileStat = null;
      try {
        fileStat = fs.statSync(filePath);
      } catch {}

      if (timeFilter.since && fileStat && fileStat.mtimeMs < timeFilter.since.getTime()) {
        continue;
      }

      let stream;
      try {
        stream = fs.createReadStream(filePath, { encoding: 'utf8' });
      } catch {
        unreadable++;
        continue;
      }

      const rl = readline.createInterface({
        input: stream,
        crlfDelay: Infinity
      });

      try {
        for await (const line of rl) {
          if (!line || !line.includes('assistant') || !line.includes('usage')) continue;
          try {
            const obj = JSON.parse(line);
            if (obj.type === 'assistant' && obj.message?.usage) {
              if (obj.isApiErrorMessage || obj.message.model === '<synthetic>') continue;

              const u = obj.message.usage;
              const inp = Number(u.input_tokens) || 0;
              const out = Number(u.output_tokens) || 0;
              const cRead = Number(u.cache_read_input_tokens) || 0;
              const cWrite = Number(u.cache_creation_input_tokens) || 0;

              if (inp + out + cRead + cWrite === 0) continue;

              const msgId = obj.message.id || obj.uuid;
              if (!msgId) continue;

              const stop = obj.message.stop_reason ?? null;
              const existing = bestEntries.get(msgId);
              if (!existing || (stop && !existing.stop) || (Boolean(stop) === Boolean(existing.stop) && out > existing.out)) {
                const parsedTime = obj.timestamp ? Date.parse(obj.timestamp) : null;
                const timestamp = (parsedTime && !Number.isNaN(parsedTime)) ? parsedTime : (fileStat ? fileStat.mtimeMs : Date.now());

                const totalInp = inp + cRead;
                const totalTok = totalInp + cWrite + out;

                bestEntries.set(msgId, {
                  id: msgId,
                  timestamp,
                  model: obj.message.model || 'claude',
                  inp: totalInp,
                  out,
                  cRead,
                  cWrite,
                  total: totalTok,
                  stop
                });
              }
            }
          } catch {
            // 忽略单行破损 JSON
          }
        }
      } catch {
        unreadable++;
      } finally {
        rl.close();
        stream.destroy();
      }
    }

    const records = [];
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

    for (const e of bestEntries.values()) {
      if (!timeFilter.includes(e.timestamp)) continue;

      tokens.input += e.inp;
      tokens.output += e.out;
      tokens.cacheRead += e.cRead;
      tokens.cacheWrite += e.cWrite;
      tokens.total += e.total;

      records.push({
        source: 'claude',
        appType: 'claude',
        id: e.id,
        timestamp: e.timestamp,
        model: e.model,
        tokens: {
          input: e.inp,
          output: e.out,
          cacheRead: e.cRead,
          cacheWrite: e.cWrite,
          total: e.total
        }
      });
    }

    return {
      name: 'claude',
      exists: true,
      fileCount: files.length,
      ...(unreadable ? { error: 'read_error' } : {}),
      records,
      tokens
    };
  }
}
