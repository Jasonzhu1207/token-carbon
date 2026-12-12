import http from 'node:http';
import { createHash } from 'node:crypto';
import { renderHtmlTemplate } from '../formatters/html-template.mjs';
import { renderSvgReceipt } from '../formatters/svg-receipt.mjs';
import { renderRankingSvgReceipt } from '../formatters/ranking-receipt.mjs';
import { apiBase, openBrowser } from '../leaderboard/client.mjs';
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
  const { session } = sub;
  const rest = {};
  for (const field of ['ok', 'first', 'login', 'id', 'rank', 'beat', 'totalUsers', 'totals', 'season',
    'submittedDay', 'kwh', 'tokens', 'turns', 'days', 'agents']) {
    if (sub[field] != null) rest[field] = sub[field];
  }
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
 * @param {Object} [options.customPaths]
 * @param {boolean} [options.openBrowser=true]
 */
export async function startWebPreview(initialData, options = {}) {
  const preferredPort = Number.isInteger(options.port) && options.port >= 0 && options.port <= 65535
    ? options.port
    : 4321;
  const offline = Boolean(options.offline);
  const shouldOpenBrowser = options.openBrowser !== false && !process.env.TOKEN_CARBON_NO_BROWSER;
  const registry = new CollectorRegistry(options.customPaths);

  const safeSubmission = sanitizeSubmission(options.submission || initialData.submission || null);
  const rawSession = offline ? null : initialData.session;
  const safeSession = sanitizeSessionMeta(rawSession);

  const previewData = {
    ...initialData,
    submission: safeSubmission,
    session: safeSession,
    offline
  };

  const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

  let lastRange;
  async function forRange(params, i18n) {
    const where = ['days', 'year', 'since', 'until', 'all'];
    if (!where.some(key => params.has(key))) return { ...previewData, i18n };
    const fields = {};
    for (const key of where) {
      if (!params.has(key)) continue;
      const value = params.get(key);
      if (params.getAll(key).length !== 1) throw new RangeError();
      if (key === 'days' || key === 'year') {
        if (!/^\d+$/.test(value)) throw new RangeError();
        fields[key] = Number(value);
      } else if (key === 'all') {
        if (value !== 'true' && value !== 'false') throw new RangeError();
        fields.all = value === 'true';
      } else {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError();
        fields[key] = value;
      }
    }
    const timeFilter = new TimeFilter({ ...fields, now: initialData.timeFilter?.now });
    const key = JSON.stringify(fields);
    if (lastRange?.key !== key) {
      if (lastRange?.pending) return null;
      const state = { key, pending: true };
      // Coalesce downloads, language switches and concurrent requests for the same data.
      state.promise = registry.collectAll(timeFilter).then(reg => {
        const physics = calculatePhysics(reg.tokens);
        return { ...previewData, registry: reg, physics, equivalents: calculateEquivalents(physics), timeFilter };
      }).finally(() => { state.pending = false; });
      lastRange = state;
    }
    return { ...await lastRange.promise, i18n };
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      const parsedUrl = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
      if (!req.headers.host || !ALLOWED_HOSTS.has(parsedUrl.hostname.toLowerCase()) ||
          parsedUrl.host !== req.headers.host.toLowerCase() || !req.url.startsWith('/') ||
          req.headers['sec-fetch-site'] === 'cross-site' ||
          (req.headers.origin && req.headers.origin !== parsedUrl.origin)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      if (parsedUrl.pathname === '/favicon.ico' || parsedUrl.pathname === '/favicon.png') {
        const buf = Buffer.from(FAVICON_DATA_URI.split(',')[1], 'base64');
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
        res.end(buf);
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

      const pathname = parsedUrl.pathname;
      if (!['/', '/index.html', '/receipt.svg', '/ranking.svg', '/api/data'].includes(pathname)) {
        res.writeHead(404).end();
        return;
      }
      const i18n = getI18n(parsedUrl.searchParams.get('lang') || previewData.i18n.lang);
      const current = await forRange(parsedUrl.searchParams, i18n);
      if (!current) {
        res.writeHead(429, { 'Retry-After': '5' }).end('Another local scan is in progress');
        return;
      }
      if (pathname === '/api/data') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(buildPublicApiData(current), null, 2));
        return;
      }
      if (pathname === '/receipt.svg' || pathname === '/ranking.svg') {
        const render = pathname === '/receipt.svg' ? renderSvgReceipt : renderRankingSvgReceipt;
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
        res.end(render(current));
        return;
      }

      const html = renderHtmlTemplate(current);
      const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] || '';
      const digest = createHash('sha256').update(script.replace(/\r\n?/g, '\n')).digest('base64');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': `default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`
      });
      res.end(html);
    } catch (err) {
      const bad = err instanceof RangeError || err.code === 'ERR_INVALID_URL';
      res.writeHead(bad ? 400 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(bad ? 'Invalid URL or time range' : 'Could not create the preview');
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
        void openBrowser(url);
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
