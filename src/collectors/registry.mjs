import { CodexCollector } from './codex.mjs';
import { ClaudeCollector } from './claude.mjs';
import { OpenCodeCollector } from './opencode.mjs';
import { GrokCollector } from './grok.mjs';
import { AntigravityCollector } from './antigravity.mjs';
import { DshCollector } from './dsh.mjs';
import { DevinCollector } from './devin.mjs';

// 工具名别名映射
const APP_ALIASES = { grokbuild: 'grok' };

/**
 * 采集器注册中心
 */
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

  /**
   * 执行所有启用的采集器并聚合数据
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   * @returns {Promise<Object>} 聚合后的全维度数据
   */
  async collectAll(timeFilter) {
    const startMs = Date.now();

    // 仅原生采集各工具本身的本地日志与数据库
    const [codexRes, claudeRes, opencodeRes, grokRes, antigravityRes, dshRes, devinRes] = await Promise.all([
      this.codex.collect(timeFilter),
      this.claude.collect(timeFilter),
      this.opencode.collect(timeFilter),
      this.grok.collect(timeFilter),
      this.antigravity.collect(timeFilter),
      this.dsh.collect(timeFilter),
      this.devin.collect(timeFilter)
    ]);

    const allRecords = [
      ...codexRes.records,
      ...claudeRes.records,
      ...opencodeRes.records,
      ...grokRes.records,
      ...antigravityRes.records,
      ...dshRes.records,
      ...devinRes.records
    ];

    const appOf = (r) => {
      const app = r.appType?.toLowerCase();
      return APP_ALIASES[app] || app;
    };

    // 按应用工具划分明细汇总
    const byApp = {
      codex: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      claude: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      opencode: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      antigravity: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      grok: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      dsh: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      devin: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      other: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 }
    };

    const overallTokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    const dateSet = new Set();
    let totalTurns = 0;
    const modelStats = {};

    for (const r of allRecords) {
      const appKey = byApp[appOf(r)] ? appOf(r) : 'other';
      const turns = r.turns ?? 1;
      const inp = r.tokens.input;
      const out = r.tokens.output;
      const cRead = r.tokens.cacheRead;
      const cWrite = r.tokens.cacheWrite;
      const totalTok = inp + cWrite + out;

      byApp[appKey].input += inp;
      byApp[appKey].output += out;
      byApp[appKey].cacheRead += cRead;
      byApp[appKey].cacheWrite += cWrite;
      byApp[appKey].total += totalTok;
      byApp[appKey].turns += turns;
      totalTurns += turns;

      overallTokens.input += inp;
      overallTokens.output += out;
      overallTokens.cacheRead += cRead;
      overallTokens.cacheWrite += cWrite;
      overallTokens.total += totalTok;

      if (r.timestamp) {
        const dStr = new Date(r.timestamp).toISOString().slice(0, 10);
        dateSet.add(dStr);
      }

      if (r.model) {
        modelStats[r.model] = (modelStats[r.model] || 0) + totalTok;
      }
    }

    const elapsedMs = Date.now() - startMs;

    return {
      timeFilter: {
        label: timeFilter.label,
        labelZh: timeFilter.labelZh,
        since: timeFilter.since ? timeFilter.since.toISOString() : null,
        until: timeFilter.until ? timeFilter.until.toISOString() : null,
        isAll: timeFilter.isAll
      },
      stats: {
        totalTurns,
        activeDays: dateSet.size,
        elapsedMs
      },
      tokens: overallTokens,
      byApp,
      modelStats,
      collectors: {
        codex: { exists: codexRes.exists, count: codexRes.records.length },
        claude: { exists: claudeRes.exists, count: claudeRes.records.length },
        opencode: { exists: opencodeRes.exists, count: opencodeRes.records.length },
        grok: { exists: grokRes.exists, count: grokRes.records.length },
        antigravity: { exists: antigravityRes.exists, count: antigravityRes.records.length },
        dsh: { exists: dshRes.exists, count: dshRes.records.length },
        devin: { exists: devinRes.exists, count: devinRes.records.length }
      }
    };
  }
}
