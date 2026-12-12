import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { BaseCollector } from './base.mjs';

const ZSTD_MAGIC = 0xfd2fb528;

/**
 * 把 DSH 的 session.jsonl.zstd 切成独立的 zstd 帧 (DSH 每次追加写一帧)。
 * 按帧头和块头走, 不靠搜魔数, 压缩数据里碰巧出现的魔数不会被误认。末尾写了一半的帧直接丢掉。
 * @param {Buffer} buf
 * @returns {Buffer[]}
 */
export function splitZstdFrames(buf) {
  const frames = [];
  let off = 0;
  while (buf.length - off >= 4) {
    const start = off;
    if (buf.readUInt32LE(off) !== ZSTD_MAGIC) break;
    off += 4;
    if (off >= buf.length) break;
    const fhd = buf[off++];
    const fcsFlag = fhd >>> 6;
    const single = (fhd & 0x20) !== 0;
    const checksum = (fhd & 0x04) !== 0;
    const dictFlag = fhd & 0x03;
    off += (single ? 0 : 1) + (dictFlag === 3 ? 4 : dictFlag) + (fcsFlag === 0 ? (single ? 1 : 0) : 1 << fcsFlag);
    let last = false;
    while (!last) {
      if (buf.length - off < 3) return frames;
      const bh = buf.readUIntLE(off, 3);
      off += 3;
      last = (bh & 1) !== 0;
      const type = (bh >>> 1) & 3;
      if (type === 3) return frames;
      off += type === 1 ? 1 : bh >>> 3;
      if (off > buf.length) return frames;
    }
    if (checksum) off += 4;
    if (off > buf.length) break;
    frames.push(buf.subarray(start, off));
  }
  return frames;
}

/**
 * 采集器：DeepSeek Harness (dsh) 本地会话解析器
 * 路径：$DSH_HOME 或 ~/.dsh 下的 sessions/<编码后的项目路径>/<会话 id>/session.jsonl(.zstd)
 * 核心规则：
 * 1. 每次模型调用写一条 type === 'assistant/message', 用量在 data.usage
 * 2. inputTokens 是未命中缓存的输入, 缓存命中另记 cacheReadTokens, 合计输入 = 两者相加
 * 3. 按消息 id 去重
 */
export class DshCollector extends BaseCollector {
  constructor(customBaseDir = null) {
    super('dsh');
    this.baseDir = customBaseDir || process.env.DSH_HOME || path.join(this.home, '.dsh');
  }

  /** 读出会话日志的明文; 解压不了 (老版本 Node 没有 zstd) 时返回 null */
  readLog(filePath) {
    let buf;
    try {
      buf = fs.readFileSync(filePath);
    } catch {
      return null;
    }
    if (!filePath.endsWith('.zstd')) return buf.toString('utf8');
    if (typeof zlib.zstdDecompressSync !== 'function') return null;
    let text = '';
    for (const frame of splitZstdFrames(buf)) {
      try {
        text += zlib.zstdDecompressSync(frame).toString('utf8');
      } catch {
        // 损坏的帧跳过, 其余照读
      }
    }
    return text;
  }

  /**
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   */
  async collect(timeFilter) {
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    const sessionsDir = path.join(this.baseDir, 'sessions');
    if (!this.exists(sessionsDir)) {
      return { name: 'dsh', exists: false, records: [], tokens };
    }

    const files = this.findFilesSafe(sessionsDir, '', 4).filter((f) => /^session\.jsonl(\.zstd)?$/.test(path.basename(f)));
    const records = [];
    const seen = new Set();
    let unreadable = 0;

    for (const file of files) {
      if (timeFilter.since) {
        try {
          if (fs.statSync(file).mtimeMs < timeFilter.since.getTime()) continue;
        } catch {
          continue;
        }
      }
      const text = this.readLog(file);
      if (text === null) {
        unreadable++;
        continue;
      }
      const sessionId = path.basename(path.dirname(file));

      for (const line of text.split('\n')) {
        // 用户消息一行能有好几 MB, 先看行首再决定要不要 JSON.parse
        if (!line.slice(0, 48).includes('"assistant/message"')) continue;
        let rec;
        try {
          rec = JSON.parse(line);
        } catch {
          continue;
        }
        if (rec.type !== 'assistant/message') continue;
        const usage = rec.data?.usage;
        if (!usage || !timeFilter.includes(rec.time)) continue;

        const id = rec.data.message?.id || `${sessionId}:${rec.data.turn}:${rec.data.step}`;
        if (seen.has(id)) continue;
        seen.add(id);

        const inp = Number(usage.inputTokens) || 0;
        const out = Number(usage.outputTokens) || 0;
        const cRead = Number(usage.cacheReadTokens) || 0;
        const cWrite = Number(usage.cacheWriteTokens) || 0;
        const totalInp = inp + cRead;
        if (totalInp + cWrite + out === 0) continue;

        records.push({
          source: 'dsh',
          appType: 'dsh',
          id,
          sessionId,
          timestamp: typeof rec.time === 'string' ? Date.parse(rec.time) : rec.time < 1e10 ? rec.time * 1000 : rec.time,
          model: rec.data.message?.source?.model || 'deepseek',
          tokens: { input: totalInp, output: out, cacheRead: cRead, cacheWrite: cWrite, total: totalInp + cWrite + out }
        });
        tokens.input += totalInp;
        tokens.output += out;
        tokens.cacheRead += cRead;
        tokens.cacheWrite += cWrite;
        tokens.total += totalInp + cWrite + out;
      }
    }

    const result = { name: 'dsh', exists: true, fileCount: files.length, records, tokens };
    if (unreadable) result.error = `${unreadable} compressed session logs need Node 22.15+ to read`;
    return result;
  }
}
