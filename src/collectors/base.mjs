import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/**
 * 采集器基类
 * 不修改原始会话。只读打开 WAL 数据库时，SQLite 可能创建辅助文件。
 */
export class BaseCollector {
  /**
   * @param {string} name - 采集器名称
   */
  constructor(name) {
    this.name = name;
    this.home = os.homedir();
    this.readError = false;
  }

  /**
   * 检查路径是否存在
   * @param {string} targetPath
   * @returns {boolean}
   */
  exists(targetPath) {
    try {
      fs.statSync(targetPath);
      return true;
    } catch (err) {
      if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') this.readError = true;
      return false;
    }
  }

  /**
   * 安全只读读取文件内容
   * @param {string} filePath
   * @returns {string|null}
   */
  readTextSafe(filePath) {
    try {
      if (!this.exists(filePath)) return null;
      return fs.readFileSync(filePath, { encoding: 'utf8', flag: 'r' });
    } catch {
      return null;
    }
  }

  /**
   * 安全递归列出目录下所有符合后缀的文件
   * @param {string} dir
   * @param {string} ext
   * @param {number} [maxDepth=6]
   * @param {number} [depth=0]
   * @returns {string[]}
   */
  findFilesSafe(dir, ext = '', maxDepth = 6, depth = 0) {
    const results = [];
    if (depth > maxDepth || !this.exists(dir)) return results;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...this.findFilesSafe(full, ext, maxDepth, depth + 1));
        } else if (entry.isFile() && (!ext || entry.name.endsWith(ext))) {
          results.push(full);
        }
      }
    } catch {
      this.readError = true;
    }
    return results;
  }

  // Node 22.15 may finalize a temporary StatementSync while its iterator is still alive.
  // Keep the statement reachable from the iterator until the scan completes.
  rows(db, sql, ...params) {
    const statement = db.prepare(sql);
    const cursor = statement.iterate(...params);
    Object.defineProperty(cursor, Symbol('keepAlive'), { value: [db, statement] });
    return cursor;
  }

  /**
   * 抽象采集方法，子类必须实现
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   * @returns {Promise<{ records: Array, summary: Object }>}
   */
  async collect(timeFilter) {
    throw new Error(`collect() must be implemented by ${this.constructor.name}`);
  }
}
