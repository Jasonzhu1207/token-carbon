import path from 'node:path';
import fs from 'node:fs';
import { BaseCollector } from './base.mjs';

/**
 * 极简快速只读 Protobuf 解码器
 * 用于解析 Antigravity step metadata 中的 Timestamp (field 1) 与 LLM Tokens (field 9)
 * @param {Buffer|Uint8Array} buf
 * @returns {Array<{ fieldNum: number, wireType: number, val?: number, sub?: Uint8Array }>}
 */
function decodeProtoFields(buf) {
  let offset = 0;
  const fields = [];
  while (offset < buf.length) {
    let key = 0, shift = 0;
    while (offset < buf.length) {
      const b = buf[offset++];
      key |= (b & 0x7f) << shift;
      if (!(b & 0x80)) break;
      shift += 7;
      if (shift > 28) break; // 防止死循环
    }
    const fieldNum = key >> 3;
    const wireType = key & 0x7;

    if (wireType === 0) { // Varint
      let val = 0n, vShift = 0n;
      while (offset < buf.length) {
        const b = BigInt(buf[offset++]);
        val |= (b & 0x7fn) << vShift;
        if (!(b & 0x80n)) break;
        vShift += 7n;
        if (vShift > 70n) break;
      }
      fields.push({ fieldNum, wireType, val: Number(val) });
    } else if (wireType === 2) { // Length-delimited
      let len = 0, lShift = 0;
      while (offset < buf.length) {
        const b = buf[offset++];
        len |= (b & 0x7f) << lShift;
        if (!(b & 0x80)) break;
        lShift += 7;
        if (lShift > 28) break;
      }
      if (len < 0 || offset + len > buf.length) break;
      const sub = buf.subarray(offset, offset + len);
      offset += len;
      fields.push({ fieldNum, wireType, sub });
    } else if (wireType === 1) { // 64-bit
      offset += 8;
    } else if (wireType === 5) { // 32-bit
      offset += 4;
    } else {
      break;
    }
  }
  return fields;
}

/**
 * 采集器：Antigravity 本地对话数据库解析器
 * 路径：~/.gemini/antigravity/conversations/*.db
 * 核心指标：
 * steps 表中 metadata blob 包含字段 1 (时间戳) 与字段 9 (LLM 生成指标：输入 Token、输出 Token)
 */
export class AntigravityCollector extends BaseCollector {
  constructor(customBaseDir = null) {
    super('antigravity');
    this.customBaseDir = customBaseDir;
    this.baseDir = customBaseDir || path.join(this.home, '.gemini', 'antigravity');
  }

  async collect(timeFilter) {
    const emptyResult = {
      name: 'antigravity',
      exists: false,
      records: [],
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    };

    const baseDirs = this.customBaseDir
      ? [this.baseDir]
      : [this.baseDir, path.join(this.home, '.gemini', 'antigravity-ide')];

    const dbFiles = [];
    for (const bDir of baseDirs) {
      if (!this.exists(bDir)) continue;
      const convDir = path.join(bDir, 'conversations');
      if (!this.exists(convDir)) continue;
      try {
        const files = fs.readdirSync(convDir, { withFileTypes: true }).filter(f => f.isFile() && f.name.endsWith('.db')).map(f => f.name);
        for (const f of files) {
          dbFiles.push({ convDir, fileName: f, dbPath: path.join(convDir, f) });
        }
      } catch { this.readError = true; }
    }

    if (dbFiles.length === 0) {
      return emptyResult;
    }

    let DatabaseSync;
    try {
      ({ DatabaseSync } = await import('node:sqlite'));
    } catch {
      return { ...emptyResult, error: 'node:sqlite requires Node 22.13+' };
    }

    const records = [];
    const seenStepIds = new Set();
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    let scannedFiles = 0;
    let unreadable = 0;

    for (const item of dbFiles) {
      const { dbPath, fileName } = item;
      const convId = fileName.replace(/\.db$/, '');

      let stat = null;
      try {
        stat = fs.statSync(dbPath);
      } catch {}

      // 基于文件修改时间快速预判 (若文件 mtime 早于 timeFilter.since，直接跳过)
      if (timeFilter.since && stat && stat.mtimeMs < timeFilter.since.getTime()) {
        continue;
      }

      let db;
      try {
        db = new DatabaseSync(dbPath, { readOnly: true });
        scannedFiles++;

        const rows = this.rows(db, "SELECT idx, metadata FROM steps WHERE metadata IS NOT NULL");
        for (const row of rows) {
          const stepKey = `${convId}:${row.idx}`;
          if (seenStepIds.has(stepKey)) continue;
          seenStepIds.add(stepKey);

          try {
            const metaFields = decodeProtoFields(Buffer.from(row.metadata));
            const f9 = metaFields.find(f => f.fieldNum === 9);
            if (!f9 || !f9.sub) continue;

            const sub9 = decodeProtoFields(f9.sub);
            const inTok = sub9.find(x => x.fieldNum === 2)?.val || 0;
            const outTok = sub9.find(x => x.fieldNum === 3)?.val || 0;
            const cacheTok = sub9.find(x => x.fieldNum === 5)?.val || 0;

            if (inTok === 0 && outTok === 0 && cacheTok === 0) continue;

            // 读取时间戳 (field 1)
            let timestampMs = stat ? stat.mtimeMs : Date.now();
            const f1 = metaFields.find(f => f.fieldNum === 1);
            if (f1 && f1.sub) {
              const tSub = decodeProtoFields(f1.sub);
              const sec = tSub.find(x => x.fieldNum === 1)?.val;
              if (sec !== undefined && sec !== null && !Number.isNaN(sec)) {
                timestampMs = sec * 1000;
              }
            }

            if (!timeFilter.includes(timestampMs)) {
              continue;
            }

            const model = 'antigravity';

            const totalInput = inTok + cacheTok;
            const totalTokens = totalInput + outTok;

            tokens.input += totalInput;
            tokens.output += outTok;
            tokens.cacheRead += cacheTok;
            tokens.total += totalTokens;

            records.push({
              source: 'antigravity',
              appType: 'antigravity',
              id: stepKey,
              sessionId: convId,
              timestamp: timestampMs,
              model,
              tokens: {
                input: totalInput,
                output: outTok,
                cacheRead: cacheTok,
                cacheWrite: 0,
                total: totalTokens
              }
            });
          } catch {
            // 忽略单步解析错误
          }
        }
        db.close();
      } catch {
        unreadable++;
        if (db) {
          try { db.close(); } catch {}
        }
      }
    }

    return {
      name: 'antigravity',
      exists: true,
      fileCount: dbFiles.length,
      scannedFiles,
      ...(unreadable ? { error: 'read_error' } : {}),
      records,
      tokens
    };
  }
}
