import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { leaderboardFilters } from '../collectors/time-filter.mjs';
import { AGENT_KEYS } from './agents.mjs';

/** GitHub OAuth App 的 Client ID 是公开信息; 设备码登录不需要 client_secret, 网页授权的 client_secret 只在 Worker 端。 */
export const GITHUB_CLIENT_ID = 'Ov23libQreGDeZAzOAMx';
export const DEFAULT_API_BASE = 'https://tokencarbon.si';
const LEGACY_WORKERS_DEV_RE = /^https:\/\/token-carbon\.[a-z0-9-]+\.workers\.dev$/;

export function apiBase() {
  const url = new URL(process.env.TOKEN_CARBON_API || DEFAULT_API_BASE);
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('TOKEN_CARBON_API must use HTTPS or local loopback');
  }
  return url.href.replace(/\/+$/, '');
}

function sessionFile() {
  return path.join(os.homedir(), '.token-carbon', 'session.json');
}

export function loadSession() {
  try {
    const s = JSON.parse(fs.readFileSync(sessionFile(), 'utf8'));
    const validApi = s.api === apiBase() || (apiBase() === DEFAULT_API_BASE && typeof s.api === 'string' && LEGACY_WORKERS_DEV_RE.test(s.api));
    if (s && typeof s.session === 'string' && s.exp > Date.now() / 1000 && validApi) return s;
  } catch {}
  return null;
}

function saveSession(s) {
  const file = sessionFile();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(s), { flag: 'wx', mode: 0o600 });
    fs.renameSync(temp, file);
  } finally {
    try { fs.unlinkSync(temp); } catch {}
  }
}

export function clearSession() {
  try {
    fs.unlinkSync(sessionFile());
    return true;
  } catch {
    return false;
  }
}

/** @returns {Promise<boolean>} 浏览器是否成功调起 (无图形环境/命令不存在时为 false) */
export function openBrowser(url) {
  if (process.env.TOKEN_CARBON_NO_BROWSER) return Promise.resolve(false);
  const [cmd, args] = process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]]
    : ['xdg-open', [url]];
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol)) return false;
  return new Promise(resolve => execFile(cmd, args, { windowsHide: true, timeout: 10000 }, err => resolve(!err)));
}

// 网络再差也不能让小票之后的流程卡住
const NET_TIMEOUT_MS = 15_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function githubForm(url, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(params), redirect: 'error',
    signal: AbortSignal.timeout(NET_TIMEOUT_MS)
  });
  return res.json();
}

/**
 * GitHub Device Flow: 不申请任何 scope, 只用于证明"你是谁"。
 * 拿到的 GitHub 令牌只会被发送给排行榜服务一次用于验证身份, 本地不保存。
 * @param {(info: { userCode: string, verificationUri: string }) => void} onCode
 * @returns {Promise<string>} GitHub access_token
 */
export async function githubDeviceLogin(onCode) {
  const start = await githubForm('https://github.com/login/device/code', { client_id: GITHUB_CLIENT_ID });
  if (!start.device_code) throw new Error(start.error_description || 'GitHub device flow unavailable');
  onCode({ userCode: start.user_code, verificationUri: start.verification_uri });

  let interval = (start.interval || 5) * 1000;
  const deadline = Date.now() + (start.expires_in || 900) * 1000;
  while (Date.now() < deadline) {
    await sleep(interval);
    const r = await githubForm('https://github.com/login/oauth/access_token', {
      client_id: GITHUB_CLIENT_ID,
      device_code: start.device_code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
    });
    if (r.access_token) return r.access_token;
    if (r.error === 'authorization_pending') continue;
    if (r.error === 'slow_down') { interval = (r.interval || interval / 1000 + 5) * 1000; continue; }
    throw new Error(r.error === 'access_denied' ? 'access_denied' : r.error || 'device_flow_failed');
  }
  throw new Error('expired');
}

/** 当前环境是否适合网页授权: 浏览器必须和 CLI 在同一台机器上。 */
export function webLoginPossible() {
  if (process.env.SSH_CONNECTION || process.env.SSH_TTY || process.env.CI) return false;
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return false;
  return true;
}

async function apiPost(pathname, body, session) {
  const res = await fetch(`${apiBase()}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) },
    body: JSON.stringify(body), redirect: 'error',
    signal: AbortSignal.timeout(NET_TIMEOUT_MS)
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data: data || {} };
}

const callbackPage = (ok, msg) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>token-carbon</title><body style="font:15px/1.7 ui-monospace,Consolas,monospace;background:#e7e3da;color:#1c1b18;margin:0;display:grid;place-items:center;min-height:100vh"><main style="background:#faf9f6;padding:32px 36px;max-width:420px;box-shadow:0 14px 30px -18px rgba(0,0,0,.45)"><h1 style="font-size:16px;margin:0 0 10px">${ok ? '✓' : '✗'} token-carbon</h1><p style="margin:0">${msg}</p></main>`;

/**
 * 网页授权 (Authorization Code + PKCE): 在 127.0.0.1 随机端口临时监听, 浏览器授权后由 Worker 跳回。
 * 回跳里只有 2 分钟有效的一次性票据, 必须配合本地保存在内存里的 PKCE verifier 才能换成会话。
 * @param {(info: { url: string, opened: boolean }) => void} onStart
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<Object>} 保存后的会话
 */
export async function webLogin(onStart, { timeoutMs = 5 * 60 * 1000 } = {}) {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

  let server;
  const result = new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      if (req.method !== 'GET' || req.headers.host !== `127.0.0.1:${server.address().port}` || !req.url.startsWith('/callback?')) {
        res.writeHead(404).end();
        return;
      }
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/callback') { res.writeHead(404).end(); return; }
      const ticket = u.searchParams.get('ticket');
      const error = u.searchParams.get('error');
      const send = (ok, msg) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).end(callbackPage(ok, msg));
      if (ticket) { send(true, '登录好了，回终端吧，这个页面可以关了。<br>Signed in. Head back to the terminal; you can close this tab.'); resolve({ ticket }); }
      else { send(false, '没登录上，回终端看看提示。<br>Sign-in didn\'t finish. Check the terminal.'); reject(new Error(error === 'access_denied' ? 'access_denied' : error === 'banned' ? 'banned' : 'web_login_failed')); }
    });
    server.once('error', reject);
  });
  result.catch(() => {});

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const timer = setTimeout(() => server.emit('error', new Error('expired')), timeoutMs);

  try {
    const url = `${apiBase()}/api/auth/start?port=${server.address().port}&challenge=${challenge}`;
    const opened = await openBrowser(url);
    onStart({ url, opened });
    const { ticket } = await result;

    const { status, data } = await apiPost('/api/auth/redeem', { ticket, verifier });
    if (status !== 200 || !data.session) {
      const err = new Error(data.error || `login_failed_${status}`);
      err.code = data.error;
      throw err;
    }
    const s = { session: data.session, login: data.login, id: data.id, exp: data.exp, api: apiBase() };
    saveSession(s);
    return s;
  } finally {
    clearTimeout(timer);
    server.closeAllConnections?.();
    server.close();
  }
}

/** Worker 是否配置了网页授权 (没配置时直接走设备码)。 */
export async function webLoginAvailable() {
  try {
    const res = await fetch(`${apiBase()}/api/health`, { signal: AbortSignal.timeout(5000) });
    return res.ok && (await res.json()).webLogin === true;
  } catch {
    return false;
  }
}

/** 用 GitHub 令牌换取排行榜会话并保存。 */
export async function exchangeSession(githubToken) {
  const { status, data } = await apiPost('/api/login', { githubToken });
  if (status !== 200 || !data.session) {
    const err = new Error(data.error || `login_failed_${status}`);
    err.code = data.error;
    throw err;
  }
  const s = { session: data.session, login: data.login, id: data.id, exp: data.exp, api: apiBase() };
  saveSession(s);
  return s;
}

const windowOf = (reg) => ({
  input: reg.tokens.input,
  output: reg.tokens.output,
  cacheRead: reg.tokens.cacheRead,
  cacheWrite: reg.tokens.cacheWrite,
  turns: reg.stats.totalTurns,
  activeDays: reg.stats.activeDays
});

// 各工具的 token 数和轮数, 只含白名单里的工具名
const agentsOf = (reg) => {
  const out = {};
  for (const key of AGENT_KEYS) {
    const s = reg.byApp[key];
    if (s && s.total > 0) out[key] = { tokens: s.total, turns: s.turns };
  }
  return out;
};

/**
 * 构建提交载荷: 仅聚合数字, 不含 prompt、路径、项目名、模型名。
 * @param {Object} data - runVibeCarbon 的结果
 * @param {import('../collectors/registry.mjs').CollectorRegistry} registry
 */
export async function buildSubmission(data, registry) {
  let windows = data.windows;
  if (!windows) {
    const { season, annual, recent } = leaderboardFilters(data.timeFilter?.now);
    windows = { season, ...await registry.collectWindows({ annual, recent }) };
  }
  return {
    season: windows.season,
    all: windowOf(windows.annual),
    d30: windowOf(windows.recent),
    agents: { all: agentsOf(windows.annual), d30: agentsOf(windows.recent) }
  };
}

export async function getProfile(session) {
  const res = await fetch(`${apiBase()}/api/me`, {
    redirect: 'error', headers: { authorization: `Bearer ${session}` },
    signal: AbortSignal.timeout(NET_TIMEOUT_MS)
  });
  if (!res.ok) return null;
  const profile = await res.json();
  return profile.ok ? profile : null;
}

/**
 * @returns {Promise<{ ok: true, result: Object } | { ok: false, code: string, status: number }>}
 */
export async function submit(payload, session) {
  const { status, data } = await apiPost('/api/submit', payload, session);
  if (status === 200 && data.ok) return { ok: true, result: data };
  return { ok: false, code: data.error || 'unknown', status };
}
