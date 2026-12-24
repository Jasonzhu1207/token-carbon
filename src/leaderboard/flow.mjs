import readline from 'node:readline/promises';
import { CollectorRegistry } from '../collectors/registry.mjs';
import {
  apiBase, buildSubmission, clearSession, exchangeSession, githubDeviceLogin,
  getProfile, loadSession, openBrowser, submit, webLogin, webLoginAvailable, webLoginPossible
} from './client.mjs';

/** Only a submitted empty line accepts the default. Missing or invalid input declines. */
export function isYes(answer, defaultYes = false) {
  if (answer === '') return defaultYes;
  if (typeof answer !== 'string') return false;
  const a = answer.trim().toLowerCase();
  return a === 'y' || a === 'yes' || a === '是' || a === '好';
}

export function isInteractive() {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY && !process.env.CI);
}

export function createPrompter() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let closed = false;
  rl.on('close', () => { closed = true; });
  return {
    /** Closing input always declines. */
    async confirm(question, defaultYes = false) {
      if (closed) return false;
      try {
        return isYes(await rl.question(question), defaultYes);
      } catch {
        return false;
      }
    },
    close() { if (!closed) rl.close(); }
  };
}

function reportLoginError(t, err) {
  if (err.code === 'banned' || err.message === 'banned') console.log(t.banned);
  else if (err.message === 'access_denied') console.log(t.loginDenied);
  else if (err.message === 'expired') console.log(t.loginExpired);
  else console.log(t.loginFailed(err.message));
}

/** 优先网页授权 (点一下即可); 不适用或失败时退回设备码。 */
async function ensureSession(t, { device = false } = {}) {
  const session = loadSession();
  if (session) return session;

  const forceDevice = device || process.env.TOKEN_CARBON_LOGIN === 'device';
  if (!forceDevice && webLoginPossible() && (await webLoginAvailable())) {
    console.log(`
${t.loginWebTitle}`);
    try {
      const s = await webLogin(({ url, opened }) => {
        console.log(opened ? t.loginWebOpened : t.loginWebManual(url));
        console.log(t.loginWaiting);
      });
      console.log(t.loginDone(s.login));
      return s;
    } catch (err) {
      // 用户明确拒绝或被封禁时不再重试; 其余情况 (超时/网络/配置) 退回设备码
      if (err.message === 'access_denied' || err.message === 'banned' || err.code === 'banned') {
        reportLoginError(t, err);
        return null;
      }
      console.log(t.loginWebFallback);
    }
  }
  return deviceLogin(t);
}

async function deviceLogin(t) {
  console.log(`
${t.loginTitle}`);
  try {
    const ghToken = await githubDeviceLogin(({ userCode, verificationUri }) => {
      console.log(t.loginStep(verificationUri, userCode));
      console.log(t.loginWaiting);
      openBrowser(verificationUri);
    });
    const session = await exchangeSession(ghToken);
    console.log(t.loginDone(session.login));
    return session;
  } catch (err) {
    reportLoginError(t, err);
    return null;
  }
}

/**
 * 参与排行榜的完整流程: 登录(仅首次) -> 构建载荷 -> 提交 -> 显示名次。
 * 任何失败都只打印提示, 不影响小票输出。
 * @param {Object} data - runVibeCarbon 的结果
 * @param {{ dryRun?: boolean, device?: boolean }} [opts]
 */
export async function joinLeaderboard(data, { dryRun = false, device = false } = {}) {
  const t = data.i18n.t.leaderboard;
  try {
    if (dryRun) {
      const payload = await buildSubmission(data, new CollectorRegistry());
      console.log(`\n${t.dryRunTitle}`);
      console.log(JSON.stringify(payload, null, 2));
      return;
    }

    const session = await ensureSession(t, { device });
    if (!session) return;

    const payload = await buildSubmission(data, new CollectorRegistry());
    console.log(t.submitting);
    const res = await submit(payload, session.session);

    const duplicate = res.code === 'already_submitted_today';
    if (res.ok || duplicate) {
      if (duplicate) console.log(t.alreadyToday);
      const result = duplicate ? await getProfile(session.session) : res.result;
      if (!result) {
        console.log(t.missingSaved);
        return null;
      }
      const { rank, totalUsers, beat, season = payload.season } = result;
      if (!duplicate) console.log(t.submitted(result.login));
      console.log(rank?.all ? t.rankLine(season, rank.all, rank.d30, totalUsers, beat?.all) : t.rankUnknown(totalUsers));
      console.log(t.board(apiBase()));
      // Keep the bearer credential entirely out of the poster renderer.
      return { ...result, season, id: session.id, login: result.login || session.login };
    }
    if (res.code === 'daily_capacity_reached') console.log(t.capacity);
    else if (res.code === 'rate_limited') console.log(t.limited);
    else if (res.code === 'season_mismatch') console.log(t.wrongSeason);
    else if (res.code === 'banned') console.log(t.banned);
    else if (res.code === 'unauthorized') { clearSession(); console.log(t.sessionExpired); }
    else console.log(t.failed(res.code));
    return null;
  } catch (err) {
    console.log(t.networkFailed(err.message));
    return null;
  }
}

export function logout(t) {
  console.log(clearSession() ? t.loggedOut : t.notLoggedIn);
}
