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

    const records = [];
    const seenMessageIds = new Set();
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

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
        continue;
      }

      const rl = readline.createInterface({
        input: stream,
        crlfDelay: Infinity
      });

      for await (const line of rl) {
        if (!line || !line.includes('"assistant"') || !line.includes('"usage"')) continue;
        try {
          const obj = JSON.parse(line);
          if (obj.type === 'assistant' && obj.message?.usage) {
            const msgId = obj.message.id || obj.uuid;
            if (msgId) {
              if (seenMessageIds.has(msgId)) {
                // 已处理过该 message.id，跳过
                continue;
              }
              seenMessageIds.add(msgId);
            }

            const parsedTime = obj.timestamp ? Date.parse(obj.timestamp) : null;
            const timestamp = (parsedTime && !Number.isNaN(parsedTime)) ? parsedTime : (fileStat ? fileStat.mtimeMs : Date.now());
            if (!timeFilter.includes(timestamp)) {
              continue;
            }

            const u = obj.message.usage;
            const inp = Number(u.input_tokens) || 0;
            const out = Number(u.output_tokens) || 0;
            const cRead = Number(u.cache_read_input_tokens) || 0;
            const cWrite = Number(u.cache_creation_input_tokens) || 0;

            const totalInp = inp + cRead;
            const totalTok = totalInp + out;

            tokens.input += totalInp;
            tokens.output += out;
            tokens.cacheRead += cRead;
            tokens.cacheWrite += cWrite;
            tokens.total += totalTok;

            records.push({
              source: 'claude',
              appType: 'claude',
              id: msgId || `claude:${records.length}`,
              timestamp,
              model: obj.message.model || 'claude',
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
          // 忽略单行破损 JSON
        }
      }
    }

    return {
      name: 'claude',
      exists: true,
      fileCount: files.length,
      records,
      tokens
    };
  }
}
