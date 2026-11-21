import http from 'node:http';
import { exec } from 'node:child_process';
import { renderHtmlTemplate } from '../formatters/html-template.mjs';
import { renderSvgReceipt } from '../formatters/svg-receipt.mjs';
import { renderRankingSvgReceipt } from '../formatters/ranking-receipt.mjs';
import { apiBase, loadSession } from '../leaderboard/client.mjs';
import { FAVICON_DATA_URI } from '../formatters/logo-assets.mjs';
import { getI18n } from '../i18n/index.mjs';
import { TimeFilter } from '../collectors/time-filter.mjs';
import { CollectorRegistry } from '../collectors/registry.mjs';
import { calculatePhysics } from '../engine/physics.mjs';
import { calculateEquivalents } from '../engine/equivalents.mjs';

function sanitizeSessionMeta(s) {
  if (!s || typeof s !== 'object') return null;
  const login = typeof s.login === 'string' ? s.login : null;
  const id = Number.isFinite(Number(s.id)) ? Number(s.id) : null;
  if (!login && id === null) return null;
  return { login, id };
}

function sanitizeSubmission(sub) {
  if (!sub || typeof sub !== 'object') return null;
  const { session, ...rest } = sub;
  const safeSession = sanitizeSessionMeta(session);
  return {
    ...rest,
    ...(rest.id == null && safeSession?.id != null ? { id: safeSession.id } : {}),
    ...(rest.login == null && safeSession?.login != null ? { login: safeSession.login } : {}),
    ...(safeSession ? { session: safeSession } : {})
  };
}

function buildPublicApiData(data) {
  return {
    registry: data.registry,
    physics: data.physics,
    equivalents: data.equivalents,
    timeFilter: data.timeFilter,
    submission: data.submission || null
  };
}

/**
 * 启动轻量级本地预览 Web 服务 (仅绑定 127.0.0.1 回环地址)
 * @param {Object} initialData - 初始计算数据
 * @param {Object} [options={}]
 * @param {number} [options.port=4321]
 * @param {Object|null} [options.submission=null]
 * @param {boolean} [options.offline=false]
 * @param {boolean} [options.openBrowser=true]
 */
export async function startWebPreview(initialData, options = {}) {
  const preferredPort = Number.isInteger(options.port) && options.port >= 0 && options.port <= 65535
    ? options.port
    : 4321;
  const offline = Boolean(options.offline);
  const shouldOpenBrowser = options.openBrowser !== false && !process.env.TOKEN_CARBON_NO_BROWSER;
  const registry = new CollectorRegistry();

  const safeSubmission = sanitizeSubmission(options.submission || initialData.submission || null);
  const rawSession = offline ? null : (initialData.session || (!safeSubmission ? loadSession() : null));
  const safeSession = sanitizeSessionMeta(rawSession);

  const previewData = {
    ...initialData,
    submission: safeSubmission,
    session: safeSession,
    offline
  };

  const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
      if (req.headers.host && !ALLOWED_HOSTS.has(parsedUrl.hostname.toLowerCase())) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (parsedUrl.pathname === '/favicon.ico' || parsedUrl.pathname === '/favicon.png') {
        const buf = Buffer.from(FAVICON_DATA_URI.split(',')[1], 'base64');
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
        res.end(buf);
        return;
      }

      if (parsedUrl.pathname === '/api/data') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(buildPublicApiData(previewData), null, 2));
        return;
      }

      if (parsedUrl.pathname === '/receipt.svg') {
        const langParam = parsedUrl.searchParams.get('lang') || previewData.i18n.lang;
        const i18n = getI18n(langParam);
        const svg = renderSvgReceipt({ ...previewData, i18n });
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
        res.end(svg);
        return;
      }

      if (parsedUrl.pathname === '/ranking.svg') {
        const langParam = parsedUrl.searchParams.get('lang') || previewData.i18n.lang;
        const i18n = getI18n(langParam);
        const svg = renderRankingSvgReceipt({ ...previewData, i18n });
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
        res.end(svg);
        return;
      }

      if (parsedUrl.pathname === '/api/top') {
        if (offline) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ offline: true }));
          return;
        }
        try {
          const r = await fetch(`${apiBase()}/api/top`, { signal: AbortSignal.timeout(6000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const text = await r.text();
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(text);
        } catch {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end('{}');
        }
        return;
      }

      // 允许动态语言与时间范围传参
      const langParam = parsedUrl.searchParams.get('lang') || previewData.i18n.lang;
      const daysParam = parsedUrl.searchParams.get('days');
      const allParam = parsedUrl.searchParams.get('all');
      const sinceParam = parsedUrl.searchParams.get('since');
      const untilParam = parsedUrl.searchParams.get('until');

      let currentData = previewData;
      const hasCustomTimeFilter = (daysParam !== null || allParam !== null || sinceParam !== null || untilParam !== null);

      if (hasCustomTimeFilter) {
        const i18n = getI18n(langParam);
        const filter = new TimeFilter({
          all: allParam === 'true',
          days: daysParam ? Number(daysParam) : undefined,
          since: sinceParam,
          until: untilParam
        });
        const regData = await registry.collectAll(filter);
        const physics = calculatePhysics(regData.tokens);
        const equivalents = calculateEquivalents(physics);
        currentData = {
          registry: regData,
          physics,
          equivalents,
          i18n,
          timeFilter: filter,
          submission: safeSubmission,
          session: safeSession,
          offline
        };
      } else if (langParam !== previewData.i18n.lang) {
        // 仅切换语言，复用已采集的数据与时间过滤器，避免丢失原有过滤与无谓重新扫描
        const i18n = getI18n(langParam);
        currentData = { ...previewData, i18n };
      }

      const html = renderHtmlTemplate(currentData);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Internal Server Error: ${err.message}`);
    }
  });

  return new Promise((resolve, reject) => {
    server.listen(preferredPort, '127.0.0.1', () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' ? addr.port : preferredPort;
      const url = `http://127.0.0.1:${actualPort}`;
      const { web } = previewData.i18n.t;
      console.log(`\n${web.started(url)}`);
      console.log(`${web.stop}\n`);

      if (shouldOpenBrowser) {
        const openCmd = process.platform === 'win32'
          ? `start "" "${url}"`
          : process.platform === 'darwin'
            ? `open "${url}"`
            : `xdg-open "${url}"`;

        exec(openCmd, () => {});
      }
      resolve({ server, port: actualPort, url });
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        // 端口被占用，尝试回环地址上的随机空闲端口
        server.listen(0, '127.0.0.1');
      } else {
        reject(err);
      }
    });
  });
}
