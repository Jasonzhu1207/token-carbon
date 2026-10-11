/**
 * 统一时间范围过滤器
 * 支持:
 * - 默认: 2026 全年 (写死, 年度小票; 想换成月度/季度以后再改)
 * - --all / -a: 全部历史会话 (无时间约束)
 * - --days <N> / -d <N>: 最近 N 天
 * - --since <YYYY-MM-DD>: 起始时间
 * - --until <YYYY-MM-DD>: 结束时间
 * - --year <YYYY>: 指定年份
 */

function parseBoundary(val, isEnd = false) {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, d] = trimmed.split('-').map(Number);
      return isEnd
        ? new Date(y, m - 1, d, 23, 59, 59, 999)
        : new Date(y, m - 1, d, 0, 0, 0, 0);
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export const DEFAULT_YEAR = 2026;

export class TimeFilter {
  /**
   * @param {Object} [options={}]
   * @param {boolean} [options.all=false]
   * @param {number} [options.days]
   * @param {string|Date} [options.since]
   * @param {string|Date} [options.until]
   * @param {number} [options.year]
   * @param {Date} [options.now=new Date()]
   */
  constructor(options = {}) {
    const now = options.now instanceof Date && !Number.isNaN(options.now.getTime()) ? options.now : new Date();
    this.now = now;
    this.isAll = Boolean(options.all);

    if (this.isAll) {
      this.since = null;
      this.until = null;
      this.label = 'All Time';
      this.labelZh = '全部历史';
      return;
    }

    if (options.days !== undefined && options.days !== null && !isNaN(options.days)) {
      const days = Number(options.days);
      if (days > 0) {
        const sinceDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        this.since = sinceDate;
        this.until = now;
        this.label = `Last ${days} Days`;
        this.labelZh = `最近 ${days} 天`;
        return;
      }
    }

    if (options.year) {
      const y = Number(options.year);
      this.since = new Date(y, 0, 1, 0, 0, 0, 0);
      this.until = new Date(y, 11, 31, 23, 59, 59, 999);
      this.label = `Year ${y}`;
      this.labelZh = `${y} 年度`;
      return;
    }

    if (options.since || options.until) {
      this.since = parseBoundary(options.since, false);
      this.until = parseBoundary(options.until, true) || now;
      const sinceStr = this.since ? this.since.toISOString().slice(0, 10) : 'Beginning';
      const untilStr = this.until ? this.until.toISOString().slice(0, 10) : 'Now';
      this.label = `${sinceStr} ~ ${untilStr}`;
      this.labelZh = `${sinceStr} 至 ${untilStr}`;
      return;
    }

    // 默认: 写死 DEFAULT_YEAR 全年, 不随系统日期变
    this.since = new Date(DEFAULT_YEAR, 0, 1, 0, 0, 0, 0);
    this.until = new Date(DEFAULT_YEAR, 11, 31, 23, 59, 59, 999);
    this.label = `Year ${DEFAULT_YEAR}`;
    this.labelZh = `${DEFAULT_YEAR} 年度`;
  }

  /**
   * 检查时间戳是否在过滤范围内
   * @param {number|Date|string} timestamp - epoch 毫秒、秒或 ISO 字符串
   * @returns {boolean}
   */
  includes(timestamp) {
    if (this.isAll) return true;
    if (timestamp === null || timestamp === undefined) return false;

    let timeMs = 0;
    if (timestamp instanceof Date) {
      timeMs = timestamp.getTime();
    } else if (typeof timestamp === 'number') {
      timeMs = timestamp < 10000000000 ? timestamp * 1000 : timestamp;
    } else if (typeof timestamp === 'string') {
      const parsed = Date.parse(timestamp);
      if (Number.isNaN(parsed)) return false;
      timeMs = parsed;
    } else {
      return false;
    }

    if (Number.isNaN(timeMs)) return false;
    if (this.since && timeMs < this.since.getTime()) return false;
    if (this.until && timeMs > this.until.getTime()) return false;
    return true;
  }

  /**
   * 获取 SQLite 的时间过滤 SQL 片段 (字段名为秒级时间戳)
   * @param {string} col - 存储秒级时间戳的列名
   * @returns {{ clause: string, params: number[] }}
   */
  getSqlSecondsFilter(col) {
    if (this.isAll) {
      return { clause: '1=1', params: [] };
    }
    const clauses = [];
    const params = [];
    if (this.since) {
      clauses.push(`${col} >= ?`);
      params.push(Math.floor(this.since.getTime() / 1000));
    }
    if (this.until) {
      clauses.push(`${col} <= ?`);
      params.push(Math.ceil(this.until.getTime() / 1000));
    }
    return {
      clause: clauses.length > 0 ? clauses.join(' AND ') : '1=1',
      params
    };
  }

  /**
   * 获取 SQLite 的时间过滤 SQL 片段 (字段名为毫秒级时间戳)
   * @param {string} col - 存储毫秒级时间戳的列名
   * @returns {{ clause: string, params: number[] }}
   */
  getSqlMsFilter(col) {
    if (this.isAll) {
      return { clause: '1=1', params: [] };
    }
    const clauses = [];
    const params = [];
    if (this.since) {
      clauses.push(`${col} >= ?`);
      params.push(this.since.getTime());
    }
    if (this.until) {
      clauses.push(`${col} <= ?`);
      params.push(this.until.getTime());
    }
    return {
      clause: clauses.length > 0 ? clauses.join(' AND ') : '1=1',
      params
    };
  }
}
