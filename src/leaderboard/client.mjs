import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exec } from 'node:child_process';
import { TimeFilter } from '../collectors/time-filter.mjs';

/** GitHub OAuth App 的 Client ID 是公开信息; Device Flow 不需要 client_secret。 */
export const GITHUB_CLIENT_ID = 'Ov23libQreGDeZAzOAMx';
export const DEFAULT_API_BASE = 'https://token-carbon.jasonzhu081207.workers.dev';

export function apiBase() {
  return (process.env.TOKEN_CARBON_API || DEFAULT_API_BASE).replace(/\/+$/, '');
}

function sessionFile() {
  return path.join(os.homedir(), '.token-carbon', 'session.json');
}

export function loadSession() {
  try {
    const s = JSON.parse(fs.readFileSync(sessionFile(), 'utf8'));
    if (s && typeof s.session === 'string' && s.exp > Date.now() / 1000 && s.api === apiBase()) return s;
  } catch {}
  return null;
}

function saveSession(s) {
  const file = sessionFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(s), { mode: 0o600 });
}

export function clearSession() {
  try {
    fs.unlinkSync(sessionFile());
    return true;
  } catch {
    return false;
  }
}

export function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"`
    : process.platform === 'darwin' ? `open "${url}"`
    : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function githubForm(url, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(params)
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

async function apiPost(pathname, body, session) {
  const res = await fetch(`${apiBase()}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) },
    body: JSON.stringify(body)
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data: data || {} };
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

/**
 * 构建提交载荷: 仅聚合数字, 不含 prompt、路径、项目名、模型名。
 * @param {Object} data - runVibeCarbon 的结果
 * @param {import('../collectors/registry.mjs').CollectorRegistry} registry
 */
export async function buildSubmission(data, registry) {
  const allReg = data.registry.timeFilter.isAll ? data.registry : await registry.collectAll(new TimeFilter({ all: true }));
  const d30Reg = await registry.collectAll(new TimeFilter({ days: 30 }));
  return { all: windowOf(allReg), d30: windowOf(d30Reg) };
}

/**
 * @returns {Promise<{ ok: true, result: Object } | { ok: false, code: string, status: number }>}
 */
export async function submit(payload, session) {
  const { status, data } = await apiPost('/api/submit', payload, session);
  if (status === 200 && data.ok) return { ok: true, result: data };
  return { ok: false, code: data.error || 'unknown', status };
}
