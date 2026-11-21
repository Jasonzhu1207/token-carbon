import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { BaseCollector } from './base.mjs';

/**
 * 采集器：Codex 本地会话日志解析器
 * 路径：~/.codex/sessions/** 与 ~/.codex/archived_sessions/**
 * 核心规则：
 * 1. 支持 .jsonl 与 .jsonl.zst 压缩日志，流式解压
 * 2. 连续相同 last_token_usage 去重 (Codex 在步骤前后各 emit 一次)
 * 3. 剔除 Fork 与 thread_spawn 子 Agent 会话头部的父级历史重放 (matching_replay_prefix)
 * 4. 忽略全 0 的空事件
 */
export class CodexCollector extends BaseCollector {
  constructor(customBaseDir = null) {
    super('codex');
    this.baseDir = customBaseDir || path.join(this.home, '.codex');
    this.cache = new Map();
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
          else if (/^rollout-.*\.jsonl(\.zst)?$/.test(entry.name)) files.push(full);
        }
      } catch {}
    };
    walk(dir);
    return files;
  }

  /**
   * 解析单份 rollout 文件 (带基于 mtime+size 的轻量缓存)
   * @param {string} filePath
   * @returns {Promise<{ filePath: string, meta: { id: string, par: string|null }, events: Array }|null>}
   */
  async parseRollout(filePath) {
    let stat = null;
    try { stat = fs.statSync(filePath); } catch { return null; }
    const cacheKey = `${filePath}:${stat.mtimeMs}:${stat.size}`;
    if (this.cache.has(cacheKey)) return this.cache.get(cacheKey);

    if (filePath.endsWith('.zst') && typeof zlib.createZstdDecompress !== 'function') {
      return null;
    }

    let stream;
    try {
      stream = fs.createReadStream(filePath);
      if (filePath.endsWith('.zst')) {
        stream = stream.pipe(zlib.createZstdDecompress());
      }
    } catch { return null; }

    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    let meta = null;
    const events = [];
    let prevKey = null;

    try {
      for await (const line of rl) {
        if (!line) continue;
        let obj;
        try { obj = JSON.parse(line); } catch { continue; }

        if (obj.type === 'session_meta' && !meta) {
          const p = obj.payload || {};
          const s = p.source;
          const par = p.forked_from_id || (typeof s === 'object' ? s?.subagent?.thread_spawn?.parent_thread_id : null);
          meta = { id: p.id, par };
        }

        if (obj.type === 'event_msg' && obj.payload?.type === 'token_count' && obj.payload.info?.last_token_usage) {
          const u = obj.payload.info.last_token_usage;
          const T = obj.payload.info.total_token_usage || {};
          const inp = Number(u.input_tokens) || 0;
          const out = Number(u.output_tokens) || 0;
          const cRead = Number(u.cached_input_tokens) || 0;
          const cWrite = Number(u.cache_write_input_tokens) || 0;
          if (inp + out === 0) continue;

          const key = `${inp}:${out}:${cRead}:${cWrite}`;
          if (key === prevKey) continue;
          prevKey = key;

          const sig = `${key}|${T.input_tokens || 0}:${T.output_tokens || 0}`;
          const totalInp = inp >= cRead ? inp : (inp + cRead);
          const ts = obj.timestamp ? Date.parse(obj.timestamp) : (stat ? stat.mtimeMs : Date.now());
          events.push({
            ts,
            inp: totalInp,
            out,
            cRead,
            cWrite,
            total: totalInp + cWrite + out,
            sig,
            ordinal: obj.ordinal
          });
        }
      }
    } catch {} finally {
      rl.close();
    }

    const fallbackId = this.extractSessionId(filePath) || path.basename(filePath);
    const result = {
      filePath,
      meta: meta || { id: fallbackId, par: null },
      events
    };
    this.cache.set(cacheKey, result);
    return result;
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

    const parsedList = (await Promise.all(files.map((f) => this.parseRollout(f)))).filter(Boolean);
    const byId = new Map();
    for (const p of parsedList) {
      if (!byId.has(p.meta.id)) byId.set(p.meta.id, []);
      byId.get(p.meta.id).push(p);
    }

    const records = [];
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

    for (const p of parsedList) {
      const sessionId = p.meta.id || this.extractSessionId(p.filePath);
      if (sessionId && excludedSessionIds.has(sessionId)) {
        continue;
      }

      // 剔除继承自父会话/父线程的前缀重放 (matching_replay_prefix)
      let startIdx = 0;
      if (p.meta.par && byId.has(p.meta.par)) {
        const parentSigs = new Set(byId.get(p.meta.par).flatMap((q) => q.events.map((e) => e.sig)));
        while (startIdx < p.events.length && parentSigs.has(p.events[startIdx].sig)) {
          startIdx++;
        }
      }

      const ownEvents = p.events.slice(startIdx);
      for (let i = 0; i < ownEvents.length; i++) {
        const ev = ownEvents[i];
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
      records,
      tokens
    };
  }
}
