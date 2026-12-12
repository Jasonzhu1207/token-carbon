/**
 * 网页授权登录 (Authorization Code + PKCE) 的签名与校验函数，兑换时由 Worker 在 D1 中原子登记票据摘要。
 *
 * 链路: CLI 在 127.0.0.1 开临时端口 (或网页端使用 source=web) -> /api/auth/start 带上 PKCE challenge 签成 state
 * -> GitHub 授权 -> /api/auth/callback 换取身份后签发 2 分钟的一次性票据, 跳回本机端口或网页 URL fragment
 * -> 客户端带 PKCE verifier 到 /api/auth/redeem 换取长期会话。
 * 长期会话从不经过浏览器地址栏; 票据即使被截获, 没有 verifier 也换不到会话。
 */
import { signSession, verifyToken } from './session.mjs';

export const STATE_TTL_SEC = 600;
export const TICKET_TTL_SEC = 120;

const B64U_43 = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9_-]{43,128}$/;

// 不同用途的令牌用不同的派生密钥签名, 防止票据/state 被当作会话使用 (反之亦然)
const keyFor = (secret, purpose) => `${secret}|${purpose}`;

function toB64u(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function pkceChallenge(verifier) {
  return toB64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
}

/** 只允许回跳到本机的非特权端口，或带 PKCE challenge 的网页登录。 */
export function parseStartParams(params) {
  if (params.get('source') === 'web') {
    const challenge = params.get('challenge') || '';
    if (!challenge) return { source: 'web' };
    if (!B64U_43.test(challenge)) return null;
    return { source: 'web', challenge };
  }
  const port = Number(params.get('port'));
  const challenge = params.get('challenge') || '';
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
  if (!B64U_43.test(challenge)) return null;
  return { port, challenge };
}

export function signState(params, secret, nowSec) {
  if (params.source === 'web') {
    const payload = { typ: 'web_state', exp: nowSec + STATE_TTL_SEC };
    if (params.challenge) payload.chal = params.challenge;
    if (params.origin) payload.ori = params.origin;
    return signSession(payload, keyFor(secret, 'state'));
  }
  return signSession({ typ: 'state', port: params.port, chal: params.challenge, exp: nowSec + STATE_TTL_SEC }, keyFor(secret, 'state'));
}

export async function readState(token, secret, nowSec) {
  const p = await verifyToken(token, keyFor(secret, 'state'), nowSec);
  if (!p) return null;
  if (p.typ === 'web_state') {
    const out = { source: 'web' };
    if (typeof p.chal === 'string') out.challenge = p.chal;
    if (typeof p.ori === 'string') out.origin = p.ori;
    return out;
  }
  if (p.typ !== 'state' || !Number.isInteger(p.port) || typeof p.chal !== 'string') return null;
  return { port: p.port, challenge: p.chal };
}

export function signTicket({ id, login, challenge }, secret, nowSec) {
  return signSession({ typ: 'ticket', nonce: crypto.randomUUID(), id, login, chal: challenge, exp: nowSec + TICKET_TTL_SEC }, keyFor(secret, 'ticket'));
}

/** @returns {Promise<{ id: number, login: string } | null>} */
export async function redeemTicket(ticket, verifier, secret, nowSec) {
  if (typeof verifier !== 'string' || !VERIFIER.test(verifier)) return null;
  const p = await verifyToken(ticket, keyFor(secret, 'ticket'), nowSec);
  if (!p || p.typ !== 'ticket' || !Number.isInteger(p.id) || typeof p.login !== 'string') return null;
  if ((await pkceChallenge(verifier)) !== p.chal) return null;
  return { id: p.id, login: p.login };
}
