/**
 * @typedef {Object} TokenUsage
 * @property {number} input
 * @property {number} output
 * @property {number} cacheRead
 * @property {number} cacheWrite
 * @property {number} total
 */

/**
 * @typedef {Object} CollectorRecord
 * @property {string} source - e.g. 'codex', 'claude', 'opencode', 'antigravity', 'grok', 'dsh', 'devin', 'cc-switch'
 * @property {string} id - unique identifier for the turn/request
 * @property {number} timestamp - epoch timestamp in milliseconds
 * @property {string} [model] - model name if available
 * @property {TokenUsage} tokens
 */

/**
 * @typedef {Object} TimeFilterOptions
 * @property {Date|null} since
 * @property {Date|null} until
 * @property {string} label - human readable label (e.g. "Year 2026", "Last 30 Days", "All Time")
 */

export const TOOL_NAMES = {
  codex: 'Codex',
  claude: 'Claude Code',
  opencode: 'OpenCode',
  antigravity: 'Antigravity',
  grok: 'Grok Build',
  dsh: 'DeepSeek Harness',
  devin: 'Devin',
  'cc-switch': 'CC-Switch'
};
