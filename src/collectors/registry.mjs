import { CcSwitchCollector } from './cc-switch.mjs';
import { CodexCollector } from './codex.mjs';
import { ClaudeCollector } from './claude.mjs';
import { OpenCodeCollector } from './opencode.mjs';
import { GrokCollector } from './grok.mjs';
import { AntigravityCollector } from './antigravity.mjs';
import { DshCollector } from './dsh.mjs';

// CC-Switch 里的 app_type 和本工具的工具名不完全一样
const APP_ALIASES = { grokbuild: 'grok' };

/**
 * 采集器注册中心与双轨数据调度器
 */
export class CollectorRegistry {
  constructor(customPaths = {}) {
    this.ccSwitch = new CcSwitchCollector(customPaths.ccSwitch);
    this.codex = new CodexCollector(customPaths.codex);
    this.claude = new ClaudeCollector(customPaths.claude);
    this.opencode = new OpenCodeCollector(customPaths.opencode);
    this.grok = new GrokCollector(customPaths.grok);
    this.antigravity = new AntigravityCollector(customPaths.antigravity);
    this.dsh = new DshCollector(customPaths.dsh);
  }

  /**
   * 执行所有启用的采集器并聚合数据
   * @param {import('./time-filter.mjs').TimeFilter} timeFilter
   * @returns {Promise<Object>} 聚合后的全维度数据
   */
  async collectAll(timeFilter) {
    const startMs = Date.now();

    // 1. 优先采集 CC-Switch (获取已被 CC-Switch 记录的 sessionId 集合)
    const ccResult = await this.ccSwitch.collect(timeFilter);
    const recordedSessions = ccResult.sessionIds || new Set();

    // 2. 并行采集其它本地原生采集器 (Codex 自动排除 CC-Switch 已收录会话)
    // CC-Switch 记 Grok 会话有两种 id: 自己导入的是会话目录名, 走代理的带 grokbuild_ 前缀
    const grokSessions = new Set([...recordedSessions].map((id) => id.replace(/^grokbuild_/, '')));
    const [codexRes, claudeRes, opencodeRes, grokRes, antigravityRes, dshRes] = await Promise.all([
      this.codex.collect(timeFilter, recordedSessions),
      this.claude.collect(timeFilter),
      this.opencode.collect(timeFilter),
      this.grok.collect(timeFilter, grokSessions),
      this.antigravity.collect(timeFilter),
      this.dsh.collect(timeFilter)
    ]);

    // 3. 合并全量明细与按工具汇总
    const allRecords = [
      ...ccResult.records,
      ...codexRes.records,
      ...claudeRes.records,
      ...opencodeRes.records,
      ...grokRes.records,
      ...antigravityRes.records,
      ...dshRes.records
    ];

    // 按应用工具划分明细汇总
    const byApp = {
      codex: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      claude: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      opencode: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      antigravity: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      grok: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      dsh: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      other: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 }
    };

    const overallTokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    const dateSet = new Set();
    const modelStats = {};

    for (const r of allRecords) {
      const app = r.appType?.toLowerCase();
      const appKey = byApp[APP_ALIASES[app] || app] ? APP_ALIASES[app] || app : 'other';
      const inp = r.tokens.input;
      const out = r.tokens.output;
      const cRead = r.tokens.cacheRead;
      const cWrite = r.tokens.cacheWrite;

      byApp[appKey].input += inp;
      byApp[appKey].output += out;
      byApp[appKey].cacheRead += cRead;
      byApp[appKey].cacheWrite += cWrite;
      byApp[appKey].total += (inp + out);
      byApp[appKey].turns += 1;

      overallTokens.input += inp;
      overallTokens.output += out;
      overallTokens.cacheRead += cRead;
      overallTokens.cacheWrite += cWrite;
      overallTokens.total += (inp + out);

      if (r.timestamp) {
        const dStr = new Date(r.timestamp).toISOString().slice(0, 10);
        dateSet.add(dStr);
      }

      if (r.model) {
        modelStats[r.model] = (modelStats[r.model] || 0) + (inp + out);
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
        totalTurns: allRecords.length,
        activeDays: dateSet.size,
        elapsedMs
      },
      tokens: overallTokens,
      byApp,
      modelStats,
      collectors: {
        ccSwitch: { exists: ccResult.exists, count: ccResult.records.length },
        codex: { exists: codexRes.exists, count: codexRes.records.length },
        claude: { exists: claudeRes.exists, count: claudeRes.records.length },
        opencode: { exists: opencodeRes.exists, count: opencodeRes.records.length },
        grok: { exists: grokRes.exists, count: grokRes.records.length },
        antigravity: { exists: antigravityRes.exists, count: antigravityRes.records.length },
        dsh: { exists: dshRes.exists, count: dshRes.records.length }
      }
    };
  }
}
