/**
 * 无状态会话令牌: base64url(payload) + '.' + base64url(HMAC-SHA256)
 * 只依赖 Web Crypto, Worker 与 Node 22 均可直接运行。
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64u(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64u(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/**
 * @param {{ id: number, login: string, exp: number }} payload - exp 为 epoch 秒
 * @param {string} secret
 */
export async function signSession(payload, secret) {
  if (!secret) throw new Error('Missing signing key');
  const body = toB64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body));
  return `${body}.${toB64u(sig)}`;
}

/**
 * 校验签名与过期时间, 返回载荷; 不检查业务字段。
 * @returns {Promise<Object | null>} 无效或过期返回 null
 */
export async function verifyToken(token, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]{43}$/.test(parts[1]) || !/^[A-Za-z0-9_-]+$/.test(parts[0])) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64u(parts[1]), enc.encode(parts[0]));
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(fromB64u(parts[0])));
    if (!payload || !Number.isFinite(payload.exp) || payload.exp <= nowSec) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * @returns {Promise<{ id: number, login: string, exp: number } | null>} 无效或过期返回 null
 */
export async function verifySession(token, secret, nowSec = Math.floor(Date.now() / 1000)) {
  const payload = await verifyToken(token, secret, nowSec);
  // 带 typ 的是 state/票据, 绝不能当长期会话用
  if (!payload || payload.typ !== undefined || !Number.isInteger(payload.id) || typeof payload.login !== 'string') return null;
  return payload;
}
