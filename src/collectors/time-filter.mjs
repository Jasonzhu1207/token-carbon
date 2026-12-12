/** Calendar labels, date-only boundaries and active days all use local time. */
export function localDay(date) {
  const d = date instanceof Date ? date : new Date(date);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

export function parseBoundary(value, isEnd = false) {
  if (value == null) return null;
  if (value instanceof Date && Number.isFinite(value.getTime())) return new Date(value);
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const [year, month, day] = text.split('-').map(Number);
      const date = new Date(year, month - 1, day);
      if (localDay(date) === text) {
        if (isEnd) date.setHours(23, 59, 59, 999);
        return date;
      }
    } else if (/^\d{4}-\d{2}-\d{2}T/.test(text) && Number.isFinite(Date.parse(text))) {
      return new Date(text);
    }
  }
  throw new RangeError('Invalid date. Use YYYY-MM-DD / 请输入有效日期');
}

export const DEFAULT_YEAR = new Date().getFullYear();

export class TimeFilter {
  constructor(options = {}) {
    const { all = false, days, year, since, until, now = new Date() } = options;
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new RangeError('Invalid clock');
    if ([Boolean(all), days != null, year != null, since != null || until != null].filter(Boolean).length > 1) {
      throw new RangeError('Choose one time range / 请选择一种统计区间');
    }
    this.now = new Date(now);
    this.isAll = Boolean(all);
    if (this.isAll) {
      this.since = null;
      this.until = null;
      this.label = 'All Time';
      this.labelZh = '全部历史';
    } else if (days != null) {
      if (!Number.isSafeInteger(days) || days <= 0 || days > 365000) {
        throw new RangeError('--days requires a positive integer (1–365000) / 天数须为正整数');
      }
      this.since = new Date(now.getTime() - days * 86_400_000);
      this.until = this.now;
      this.label = `Last ${days} Days`;
      this.labelZh = `最近 ${days} 天`;
    } else if (since != null || until != null) {
      this.since = parseBoundary(since);
      this.until = parseBoundary(until, true) || this.now;
      if (this.since && this.since > this.until) {
        throw new RangeError('--since is after --until / 起始日期晚于截止日期');
      }
      this.label = `${this.since ? localDay(this.since) : 'Beginning'} ~ ${localDay(this.until)}`;
      this.labelZh = `${this.since ? localDay(this.since) : '最早'} 至 ${localDay(this.until)}`;
    } else {
      const y = year ?? now.getFullYear();
      if (!Number.isInteger(y) || y < 1000 || y > 9999) {
        throw new RangeError('--year requires YYYY / 年份须为四位数字');
      }
      this.year = y;
      this.since = new Date(y, 0, 1);
      this.until = new Date(y, 11, 31, 23, 59, 59, 999);
      this.label = `Year ${y}`;
      this.labelZh = `${y} 年度`;
    }
  }

  includes(timestamp) {
    if (timestamp == null) return false;
    const ms = typeof timestamp === 'number'
      ? (timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp)
      : timestamp instanceof Date ? timestamp.getTime() : Date.parse(timestamp);
    return Number.isFinite(ms) && (!this.since || ms >= this.since.getTime()) && (!this.until || ms <= this.until.getTime());
  }

  getSqlSecondsFilter(col) { return this.sqlFilter(col, 1000); }
  getSqlMsFilter(col) { return this.sqlFilter(col, 1); }

  sqlFilter(col, unit) {
    const clauses = [];
    const params = [];
    if (this.since) {
      clauses.push(`${col} >= ?`);
      params.push(Math.ceil(this.since.getTime() / unit));
    }
    if (this.until) {
      clauses.push(`${col} <= ?`);
      params.push(Math.floor(this.until.getTime() / unit));
    }
    return { clause: clauses.join(' AND ') || '1=1', params };
  }
}

/** The board changes season at UTC midnight. Aggregate local usage only up to the scan. */
export function leaderboardFilters(now = new Date()) {
  const season = now.getUTCFullYear();
  const start = new Date(season, 0, 1);
  const end = new Date(Math.min(now.getTime(), new Date(season + 1, 0, 1).getTime() - 1));
  // West of UTC a new season can start before local Jan 1. Return empty windows then.
  const until = new Date(Math.max(start.getTime(), end.getTime()));
  const since = new Date(Math.max(start.getTime(), until.getTime() - 30 * 86_400_000));
  return {
    season,
    annual: new TimeFilter({ since: start, until, now }),
    recent: new TimeFilter({ since, until, now })
  };
}
