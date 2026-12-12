import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { BaseCollector } from './base.mjs';

/**
 * 采集器：Codex 本地会话日志解析器
 * 路径：~/.codex/sessions/** 与 ~/.codex/archived_sessions/**
 * 核心规则：
 * 1. 支持 .jsonl 与 .jsonl.zst 压缩日志，流式解压
 * 2. 结合累计用量区分重复事件与用量相同的独立请求
 * 3. 剔除 Fork 与 thread_spawn 子 Agent 会话头部的父级历史重放 (matching_replay_prefix)
 * 4. 忽略全 0 的空事件
 */
export class CodexCollector extends BaseCollector {
  constructor(customBaseDir = null) {
    super('codex');
    this.baseDir = customBaseDir || process.env.CODEX_HOME || path.join(this.home, '.codex');
  }

  /**
   * 从文件名中抽取 sessionId
   * @param {string} filePath
   * @returns {string|null}
   */
  extractSessionId(filePath) {
    const match = path.basename(filePath).match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    return match ? match[1].toLowerCase() : null;
  }

  /**
   * 递归查找所有 rollout 日志 (含 .jsonl 与 .jsonl.zst)
   * @param {string} dir
   * @returns {string[]}
   */
  findRolloutFiles(dir) {
    const files = [];
    const walk = (d) => {
      if (!this.exists(d)) return;
      try {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (entry.isFile() && /^rollout-.*\.jsonl(\.zst)?$/.test(entry.name)) files.push(full);
        }
      } catch { this.readError = true; }
    };
    walk(dir);
    return files;
  }

  /**
   * 解析单份 rollout 文件
   * @param {string} filePath
   * @returns {Promise<{ filePath: string, meta: { id: string, par: string|null }, events: Array }|null>}
   */
  async parseRollout(filePath) {
    let stat = null;
    try { stat = fs.statSync(filePath); } catch { return null; }
    const compressed = filePath.endsWith('.zst');
    if (compressed && typeof zlib.createZstdDecompress !== 'function') return null;
    let meta = null;
    const events = [];
    let prevKey = null;

    let error = false;

    function onLine(line) {
      // Ignore prompt, result and media rows before UTF-8 decoding and JSON parsing.
      if (!line.includes('"token_count"') && (meta || !line.includes('"session_meta"'))) return;
      let obj;
      try { obj = JSON.parse(line.toString('utf8')); } catch { return; }
      if (obj.type === 'session_meta' && !meta) {
        const p = obj.payload || {};
        meta = { id: p.id, par: p.forked_from_id || p.source?.subagent?.thread_spawn?.parent_thread_id };
        return;
      }
      if (obj.type !== 'event_msg' || obj.payload?.type !== 'token_count') return;
      const info = obj.payload.info;
      const u = info?.last_token_usage;
      if (!u) return;
      const totals = info.total_token_usage;
      const inp = Number(u.input_tokens) || 0;
      const out = Number(u.output_tokens) || 0;
      const cRead = Number(u.cached_input_tokens) || 0;
      const cWrite = Number(u.cache_write_input_tokens) || 0;
      if (inp + out + cWrite === 0) return;
      const sig = `${inp}:${out}:${cRead}:${cWrite}|${totals?.input_tokens ?? ''}:${totals?.output_tokens ?? ''}:${totals?.total_tokens ?? ''}`;
      if (sig === prevKey) return;
      prevKey = sig;
      const totalInp = inp >= cRead ? inp : inp + cRead;
      const ts = obj.timestamp ? Date.parse(obj.timestamp) : stat.mtimeMs;
      events.push({ ts, inp: totalInp, out, cRead, cWrite, total: totalInp + cWrite + out, sig, ordinal: obj.ordinal });
    }

    async function consume(stream) {
      let parts = [], length = 0, skip = false;
      for await (const chunk of stream) {
        let start = 0;
        while (start < chunk.length) {
          const nl = chunk.indexOf(10, start);
          const bytes = chunk.subarray(start, nl === -1 ? chunk.length : nl);
          if (!skip && nl === -1) {
            parts.push(bytes);
            length += bytes.length;
            // Large unrelated rows (e.g. base64 images) must not collect in memory.
            if (length > 4096 && length - bytes.length <= 4096) {
              const head = Buffer.concat(parts, 4096);
              if (!head.includes('"token_count"') && !head.includes('"session_meta"')) {
                skip = true;
                parts = [];
              }
            }
          }
          if (nl === -1) break;
          if (!skip) onLine(parts.length ? Buffer.concat([...parts, bytes]) : bytes);
          parts = [];
          length = 0;
          skip = false;
          start = nl + 1;
        }
      }
      if (parts.length && !skip) onLine(Buffer.concat(parts));
    }
    try {
      const input = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
      if (compressed) await pipeline(input, zlib.createZstdDecompress({ chunkSize: 128 * 1024 }), consume);
      else await consume(input);
    } catch {
      error = true;
    }

    const fallbackId = this.extractSessionId(filePath) || path.basename(filePath);
    return { filePath, meta: { ...meta, id: meta?.id || fallbackId }, events, error };
  }

  /**
   * 采集所有 Codex 会话
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   * @param {Set<string>} [excludedSessionIds=new Set()]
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

    const rawFiles = [
      ...this.findRolloutFiles(sessionsDir),
      ...this.findRolloutFiles(archivedDir)
    ];

    if (rawFiles.length === 0) {
      return { ...emptyResult, exists: true };
    }

    // 若同一文件同时存在 .jsonl 与 .jsonl.zst，优先使用 .jsonl
    const fileMap = new Map();
    for (const f of rawFiles) {
      const norm = f.replace(/\.zst$/, '');
      if (!fileMap.has(norm) || !f.endsWith('.zst')) {
        fileMap.set(norm, f);
      }
    }
    const files = [...fileMap.values()];

    const parsedList = new Array(files.length);
    let next = 0;
    const readNext = async () => {
      while (next < files.length) {
        const index = next++;
        parsedList[index] = await this.parseRollout(files[index]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(files.length, 4) }, readNext));
    const parentIds = new Set(parsedList.map(p => p?.meta.par).filter(Boolean));
    const parents = new Map();
    const counts = new Map();
    for (const p of parsedList) {
      if (!p) continue;
      const { id } = p.meta;
      counts.set(id, (counts.get(id) || 0) + 1);
      if (!parentIds.has(id)) continue;
      if (!parents.has(id)) parents.set(id, new Set());
      const sigs = parents.get(id);
      for (const event of p.events) sigs.add(event.sig);
    }

    const copies = new Map();
    const records = [];
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

    for (const p of parsedList) {
      if (!p) continue;
      const sessionId = p.meta.id;
      if (counts.get(sessionId) > 1 && !copies.has(sessionId)) copies.set(sessionId, new Set());
      const seen = copies.get(sessionId);
      if (sessionId && excludedSessionIds.has(sessionId)) {
        continue;
      }

      // 剔除继承自父会话/父线程的前缀重放 (matching_replay_prefix)
      let startIdx = 0;
      const parentSigs = parents.get(p.meta.par);
      while (startIdx < p.events.length && parentSigs?.has(p.events[startIdx].sig)) startIdx++;
      for (let i = startIdx; i < p.events.length; i++) {
        const ev = p.events[i];
        if (seen) {
          const key = `${ev.ts}:${ev.sig}`;
          if (seen.has(key)) continue;
          seen.add(key);
        }
        if (!timeFilter.includes(ev.ts)) {
          continue;
        }

        tokens.input += ev.inp;
        tokens.output += ev.out;
        tokens.cacheRead += ev.cRead;
        tokens.cacheWrite += ev.cWrite;
        tokens.total += ev.total;

        records.push({
          source: 'codex',
          appType: 'codex',
          id: `${sessionId || 'codex'}:${ev.ordinal ?? i}`,
          sessionId,
          timestamp: ev.ts,
          model: 'codex',
          tokens: {
            input: ev.inp,
            output: ev.out,
            cacheRead: ev.cRead,
            cacheWrite: ev.cWrite,
            total: ev.total
          }
        });
      }
    }

    return {
      name: 'codex',
      exists: true,
      fileCount: files.length,
      ...(parsedList.some(p => !p || p.error) ? { error: 'read_error' } : {}),
      records,
      tokens
    };
  }
}
