import readline from 'node:readline/promises';
import { CollectorRegistry } from '../collectors/registry.mjs';
import {
  apiBase, buildSubmission, clearSession, exchangeSession, githubDeviceLogin,
  loadSession, openBrowser, submit
} from './client.mjs';

/** 回车默认 yes。 */
export function isYes(answer) {
  const a = String(answer ?? '').trim().toLowerCase();
  return a === '' || a === 'y' || a === 'yes' || a === '是' || a === '好';
}

export function isInteractive() {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export function createPrompter() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let closed = false;
  rl.on('close', () => { closed = true; });
  return {
    /** @returns {Promise<boolean>} 回车=是; 输入流被关闭(Ctrl+C/Ctrl+D)=否 */
    async confirm(question) {
      if (closed) return false;
      try {
        return isYes(await rl.question(question));
      } catch {
        return false;
      }
    },
    close() { if (!closed) rl.close(); }
  };
}

async function ensureSession(t) {
  let session = loadSession();
  if (session) return session;

  console.log(`\n${t.loginTitle}`);
  try {
    const ghToken = await githubDeviceLogin(({ userCode, verificationUri }) => {
      console.log(t.loginStep(verificationUri, userCode));
      console.log(t.loginWaiting);
      openBrowser(verificationUri);
    });
    session = await exchangeSession(ghToken);
    console.log(t.loginDone(session.login));
    return session;
  } catch (err) {
    if (err.code === 'banned') console.log(t.banned);
    else if (err.message === 'access_denied') console.log(t.loginDenied);
    else if (err.message === 'expired') console.log(t.loginExpired);
    else console.log(t.loginFailed(err.message));
    return null;
  }
}

/**
 * 参与排行榜的完整流程: 登录(仅首次) -> 构建载荷 -> 提交 -> 显示名次。
 * 任何失败都只打印提示, 不影响小票输出。
 * @param {Object} data - runVibeCarbon 的结果
 * @param {{ dryRun?: boolean }} [opts]
 */
export async function joinLeaderboard(data, { dryRun = false } = {}) {
  const t = data.i18n.t.leaderboard;
  try {
    if (dryRun) {
      const payload = await buildSubmission(data, new CollectorRegistry());
      console.log(`\n${t.dryRunTitle}`);
      console.log(JSON.stringify(payload, null, 2));
      return;
    }

    const session = await ensureSession(t);
    if (!session) return;

    const payload = await buildSubmission(data, new CollectorRegistry());
    console.log(t.submitting);
    const res = await submit(payload, session.session);

    if (res.ok) {
      const { rank, totalUsers } = res.result;
      console.log(t.submitted(res.result.login));
      console.log(rank && rank.all ? t.rankLine(rank.all, rank.d30, totalUsers) : t.rankUnknown(totalUsers));
      console.log(t.board(apiBase()));
      return;
    }
    if (res.code === 'already_submitted_today') console.log(t.alreadyToday);
    else if (res.code === 'daily_capacity_reached') console.log(t.capacity);
    else if (res.code === 'banned') console.log(t.banned);
    else if (res.code === 'unauthorized') { clearSession(); console.log(t.sessionExpired); }
    else console.log(t.failed(res.code));
  } catch (err) {
    console.log(t.networkFailed(err.message));
  }
}

export function logout(t) {
  console.log(clearSession() ? t.loggedOut : t.notLoggedIn);
}
