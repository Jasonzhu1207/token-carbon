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

/**
 * 启动轻量级本地预览 Web 服务
 * @param {Object} initialData - 初始计算数据
 * @param {Object} [options={}]
 * @param {number} [options.port=4321]
 */
export async function startWebPreview(initialData, options = {}) {
  const preferredPort = options.port || 4321;
  const registry = new CollectorRegistry();

  initialData.submission = options.submission || initialData.submission || null;
  if (!initialData.submission && !initialData.session) {
    initialData.session = loadSession();
  }

  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url, `http://${req.headers.host}`);

      if (parsedUrl.pathname === '/favicon.ico' || parsedUrl.pathname === '/favicon.png') {
        const buf = Buffer.from(FAVICON_DATA_URI.split(',')[1], 'base64');
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
        res.end(buf);
        return;
      }

      if (parsedUrl.pathname === '/api/data') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(initialData, null, 2));
        return;
      }

      if (parsedUrl.pathname === '/receipt.svg') {
        const langParam = parsedUrl.searchParams.get('lang') || initialData.i18n.lang;
        const i18n = getI18n(langParam);
        const svg = renderSvgReceipt({ ...initialData, i18n });
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
        res.end(svg);
        return;
      }

      if (parsedUrl.pathname === '/ranking.svg') {
        const langParam = parsedUrl.searchParams.get('lang') || initialData.i18n.lang;
        const i18n = getI18n(langParam);
        const svg = renderRankingSvgReceipt({ ...initialData, i18n });
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
        res.end(svg);
        return;
      }

      if (parsedUrl.pathname === '/api/top') {
        try {
          const r = await fetch(`${apiBase()}/api/top`, { signal: AbortSignal.timeout(6000) });
          const text = await r.text();
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
          res.end(text);
        } catch {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end('{}');
        }
        return;
      }

      // 允许动态语言与时间范围传参
      const langParam = parsedUrl.searchParams.get('lang') || initialData.i18n.lang;
      const daysParam = parsedUrl.searchParams.get('days');
      const allParam = parsedUrl.searchParams.get('all');
      const sinceParam = parsedUrl.searchParams.get('since');
      const untilParam = parsedUrl.searchParams.get('until');

      let currentData = initialData;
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
        currentData = { registry: regData, physics, equivalents, i18n, timeFilter: filter };
      } else if (langParam !== initialData.i18n.lang) {
        // 仅切换语言，复用已采集的数据与时间过滤器，避免丢失原有过滤与无谓重新扫描
        const i18n = getI18n(langParam);
        currentData = { ...initialData, i18n };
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
    server.listen(preferredPort, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' ? addr.port : preferredPort;
      const url = `http://localhost:${actualPort}`;
      const { web } = initialData.i18n.t;
      console.log(`\n${web.started(url)}`);
      console.log(`${web.stop}\n`);

      // 跨平台自动调起浏览器
      const openCmd = process.platform === 'win32'
        ? `start "" "${url}"`
        : process.platform === 'darwin'
          ? `open "${url}"`
          : `xdg-open "${url}"`;

      exec(openCmd, () => {});
      resolve({ server, port: actualPort, url });
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        // 端口被占用，尝试随机空闲端口
        server.listen(0);
      } else {
        reject(err);
      }
    });
  });
}
