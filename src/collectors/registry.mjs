import { CodexCollector } from './codex.mjs';
import { ClaudeCollector } from './claude.mjs';
import { OpenCodeCollector } from './opencode.mjs';
import { GrokCollector } from './grok.mjs';
import { AntigravityCollector } from './antigravity.mjs';
import { DshCollector } from './dsh.mjs';
import { DevinCollector } from './devin.mjs';

import { TimeFilter, localDay } from './time-filter.mjs';
import { AGENT_KEYS } from '../leaderboard/agents.mjs';

const totals = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 });
const sources = [...AGENT_KEYS, 'other'];

function createSummary(timeFilter) {
  const days = new Set();
  const result = {
    timeFilter: {
      label: timeFilter.label, labelZh: timeFilter.labelZh,
      since: timeFilter.since?.toISOString() ?? null,
      until: timeFilter.until?.toISOString() ?? null,
      isAll: timeFilter.isAll
    },
    stats: { totalTurns: 0, activeDays: 0, elapsedMs: 0 },
    tokens: totals(),
    byApp: Object.fromEntries(sources.map(key => [key, { ...totals(), turns: 0 }])),
    modelStats: Object.create(null),
    collectors: {}
  };

  function add(source, { records, error, exists }) {
    const info = result.collectors[source] = { exists, count: 0 };
    // Raw DB errors can contain local paths. Surface the source, never the raw error.
    if (error) info.warning = error === 'unsupported_schema' ? error : 'read_error';
    for (const record of records) {
      if (!timeFilter.includes(record.timestamp)) continue;
      const { input, output, cacheRead = 0, cacheWrite = 0 } = record.tokens;
      const turns = record.turns ?? 1;
      const total = input + output + cacheWrite;
      if (![input, output, cacheRead, cacheWrite, turns, total].every(v => Number.isSafeInteger(v) && v >= 0) || cacheRead > input) {
        info.warning = 'invalid_usage';
        continue;
      }
      if (!total) continue;
      const app = result.byApp[source];
      for (const dest of [app, result.tokens]) {
        dest.input += input;
        dest.output += output;
        dest.cacheRead += cacheRead;
        dest.cacheWrite += cacheWrite;
        dest.total += total;
      }
      app.turns += turns;
      result.stats.totalTurns += turns;
      info.count++;
      days.add(localDay(record.timestamp));
      if (record.model) result.modelStats[record.model] = (result.modelStats[record.model] || 0) + total;
    }
    result.stats.activeDays = days.size;
  }
  return { result, add };
}

function coveringRange(filters) {
  if (filters.length === 1) return filters[0];
  if (filters.some(f => f.isAll)) return new TimeFilter({ all: true });
  return new TimeFilter({
    since: filters.every(f => f.since) ? new Date(Math.min(...filters.map(f => f.since.getTime()))) : null,
    until: new Date(Math.max(...filters.map(f => f.until.getTime())))
  });
}

export class CollectorRegistry {
  constructor(customPaths = {}) {
    this.codex = new CodexCollector(customPaths.codex);
    this.claude = new ClaudeCollector(customPaths.claude);
    this.opencode = new OpenCodeCollector(customPaths.opencode);
    this.grok = new GrokCollector(customPaths.grok);
    this.antigravity = new AntigravityCollector(customPaths.antigravity);
    this.dsh = new DshCollector(customPaths.dsh);
    this.devin = new DevinCollector(customPaths.devin);
  }

  async collectAll(timeFilter, onProgress) {
    return (await this.collectWindows({ selected: timeFilter }, onProgress)).selected;
  }

  /** Scan each tool once. Fold the same records into the receipt and both board windows. */
  async collectWindows(windows, onProgress) {
    const start = Date.now();
    const range = coveringRange(Object.values(windows));
    const summaries = Object.entries(windows).map(([key, filter]) => [key, createSummary(filter)]);
    await Promise.all(AGENT_KEYS.map(async key => {
      let data;
      try {
        this[key].readError = false;
        data = await this[key].collect(range);
        if (this[key].readError) data = { ...data, error: 'read_error' };
      } catch {
        data = { exists: true, records: [], error: 'read_error' };
      }
      for (const [, summary] of summaries) summary.add(key, data);
      onProgress?.(key);
    }));
    return Object.fromEntries(summaries.map(([key, { result }]) => {
      result.stats.elapsedMs = Date.now() - start;
      return [key, result];
    }));
  }
}
