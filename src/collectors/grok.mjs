import path from 'node:path';
import { BaseCollector } from './base.mjs';

/**
 * 采集器：Grok Build 本地会话解析器
 * 路径：~/.grok
 * 本地通常为空或通过 CC-Switch 记录，做优雅安全回退
 */
export class GrokCollector extends BaseCollector {
  constructor(customBaseDir = null) {
    super('grok');
    this.baseDir = customBaseDir || path.join(this.home, '.grok');
  }

  async collect(timeFilter) {
    const emptyResult = {
      name: 'grok',
      exists: false,
      records: [],
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    };

    if (!this.exists(this.baseDir)) {
      return emptyResult;
    }

    const files = [
      ...this.findFilesSafe(this.baseDir, '.jsonl'),
      ...this.findFilesSafe(this.baseDir, '.json')
    ];

    if (files.length === 0) {
      return { ...emptyResult, exists: true };
    }

    // 若未来有本地文件，可在此处扩展解析
    return {
      name: 'grok',
      exists: true,
      fileCount: files.length,
      records: [],
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    };
  }
}
