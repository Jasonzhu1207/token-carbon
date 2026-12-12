import { renderSvgReceipt } from './svg-receipt.mjs';
import { renderAsciiReceipt } from './ascii-receipt.mjs';
import { renderRankingSvgReceipt, rankingData } from './ranking-receipt.mjs';
import { FAVICON_DATA_URI, LOGO_DATA_URI } from './logo-assets.mjs';

function escapeHtml(unsafe) {
  if (unsafe === undefined || unsafe === null) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(val) {
  return JSON.stringify(val)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

/**
 * 生成双栏工作台 Web 视图 HTML (左侧小票，右侧排名情况与战报卡)
 * @param {Object} data - 包含 registry, physics, equivalents, i18n, submission, session, offline
 * @returns {string} HTML 字符串
 */
export function renderHtmlTemplate(data) {
  const { i18n, registry } = data;
  const { physics } = rankingData(data);
  const { t, lang } = i18n;
  const isZh = lang === 'zh';
  const offline = Boolean(data.offline);

  const svg = renderSvgReceipt(data);
  const rankingSvg = renderRankingSvgReceipt(data);
  const ascii = renderAsciiReceipt(data, { noColor: true });

  const sub = data.submission || {};
  const session = offline ? null : (data.session || sub.session || null);
  const login = sub.login || session?.login || null;

  const season = Number(sub.season || data.windows?.season) || new Date().getUTCFullYear();
  const rank = sub.rank || {};
  const beat = sub.beat || {};
  const totalUsers = Number.isFinite(sub.totalUsers) && sub.totalUsers > 0 ? sub.totalUsers : null;
  const rankAll = rank.all ?? null;
  const rank30d = rank.d30 ?? null;
  const isSubmitted = Boolean(rankAll || sub.ok || totalUsers);
  const beatVal = beat.all ?? null;
  const warnings = Object.entries(registry.collectors || {}).filter(([, info]) => info.warning)
    .map(([key]) => t.appBreakdown[key] || key).join(', ');
  const missing = data.physics.tokens.total === 0;
  const emptyHint = registry.timeFilter?.isAll ? t.appBreakdown.emptyHintAll : t.appBreakdown.emptyHint;

  const rankSubtext = [
    rank30d ? (isZh ? `提交前 30 天排位: 第 ${rank30d} 名` : `30 days at submission: #${rank30d}`) : '',
    totalUsers ? (isZh ? `榜上共 ${totalUsers} 人` : `Total ${totalUsers} people`) : ''
  ].filter(Boolean).join(' · ');
  const periodSubtitle = isSubmitted
    ? (isZh ? `${season} 年度统计` : `Year ${season}`)
    : (isZh ? (registry?.timeFilter?.labelZh || `${season} 年度`) : (registry?.timeFilter?.label || `Year ${season}`));

  const totalTokens = physics?.tokens?.total || 0;
  const verdicts = t.verdicts || [];
  const verdict = !totalTokens ? { title: t.appBreakdown.noVerdict, comment: emptyHint } : verdicts.find((v) => totalTokens < v.threshold) || verdicts[verdicts.length - 1] || { title: '赛博炼丹师', comment: 'AI 编程碳排实至名归。' };

  const w = t.web;

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${t.header.storeName} — Token Carbon</title>
  <link rel="icon" type="image/png" href="${FAVICON_DATA_URI}">
  <style>
    :root {
      --desk: #e7e3da;
      --paper: #faf9f6;
      --ink:  #1c1b18;
      --dim:  #77736a;
      --rule: #b9b4a8;
      --hot:  #c8321e;
      --green: #16a34a;
      --mono: ui-monospace, "SF Mono", "JetBrains Mono", Consolas, "Courier New", "Noto Sans Mono CJK SC", "Microsoft YaHei", monospace;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --desk: #1a1916;
        --paper: #252320;
        --ink: #ece8de;
        --dim: #8d897f;
        --rule: #4a483f;
      }
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      background: var(--desk);
      color: var(--ink);
      font: 13px/1.5 var(--mono);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 28px 16px 56px;
    }

    .brand-header {
      display: flex;
      flex-direction: column;
      align-items: center;
      margin-bottom: 24px;
      text-align: center;
      gap: 6px;
    }
    .brand-logo {
      display: block;
      width: 52px;
      height: 52px;
      filter: drop-shadow(0 4px 10px rgba(0,0,0,0.18));
      user-select: none;
      transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .brand-logo:hover {
      transform: translateY(-2px) scale(1.05);
    }
    .brand-name {
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--ink);
    }
    .brand-sub {
      font-size: 11px;
      color: var(--dim);
      letter-spacing: 0.04em;
    }

    /* 左右双栏优雅工作台 (宽屏并排，窄屏流式) */
    .workbench {
      display: grid;
      grid-template-columns: 460px minmax(380px, 490px);
      gap: 36px;
      max-width: 1020px;
      width: 100%;
      margin: 0 auto;
      align-items: start;
      justify-content: center;
    }

    @media (max-width: 960px) {
      .workbench {
        grid-template-columns: 1fr;
        max-width: 480px;
      }
    }

    .col-receipt {
      display: flex;
      flex-direction: column;
      align-items: center;
      width: 100%;
    }

    .receipt-wrap {
      width: 100%;
      filter: drop-shadow(0 14px 24px rgba(0,0,0,0.22));
    }
    .receipt-wrap svg { display: block; width: 100%; height: auto; }

    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      margin-top: 20px;
      width: 100%;
    }
    .btn {
      font: inherit;
      color: var(--ink);
      background: transparent;
      border: 1px solid var(--ink);
      padding: 6px 12px;
      cursor: pointer;
      font-size: 12px;
      transition: all 0.15s ease;
    }
    .btn:hover { background: var(--ink); color: var(--desk); }
    .btn:focus-visible { outline: 2px solid var(--hot); outline-offset: 2px; }
    .btn-main { background: var(--ink); color: var(--desk); }
    .btn-main:hover { background: var(--hot); border-color: var(--hot); color: #fff; }
    .btn-sm { padding: 4px 8px; font-size: 11px; }

    /* 右侧排名情况面板 */
    .col-ranking {
      display: flex;
      flex-direction: column;
      gap: 20px;
      width: 100%;
    }

    .slip {
      background: var(--paper);
      padding: 26px 24px;
      box-shadow: 0 1px 0 rgba(0,0,0,.06), 0 14px 28px -18px rgba(0,0,0,.35);
      position: relative;
      border: 1px solid rgba(0,0,0,.06);
    }
    .slip::before, .slip::after {
      content: ""; position: absolute; left: 0; right: 0; height: 6px;
    }
    .slip::before { top: -6px; background: conic-gradient(from -45deg at bottom, #0000, var(--paper) 1deg 89deg, #0000 90deg) 50% 0 / 12px 100%; }
    .slip::after { bottom: -6px; background: conic-gradient(from 135deg at top, #0000, var(--paper) 1deg 89deg, #0000 90deg) 50% 0 / 12px 100%; }

    .panel-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2px dashed var(--rule);
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .user-badge {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .user-avatar {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--rule);
      object-fit: cover;
    }
    .user-handle {
      font-weight: 700;
      font-size: 14px;
    }
    .tag-listed {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      background: #16a34a;
      color: #fff;
      border-radius: 2px;
      letter-spacing: 0.05em;
    }
    .tag-local {
      background: var(--dim);
    }

    /* 核心排位大字 */
    .rank-hero {
      text-align: center;
      padding: 14px 0 18px;
      border-bottom: 1px dashed var(--rule);
    }
    .rank-hero-label {
      font-size: 11px;
      letter-spacing: 0.08em;
      color: var(--dim);
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    .rank-hero-num {
      font-size: 38px;
      font-weight: 900;
      color: var(--hot);
      line-height: 1.1;
      letter-spacing: -0.02em;
    }
    .rank-beat {
      display: inline-block;
      margin-top: 8px;
      padding: 3px 10px;
      background: rgba(22, 163, 74, 0.12);
      color: var(--green);
      font-weight: 700;
      font-size: 12px;
      border-radius: 3px;
    }
    .rank-subtext {
      margin-top: 8px;
      font-size: 11px;
      color: var(--dim);
    }

    /* 称号与评语图章 */
    .stamp-box {
      margin: 16px 0;
      padding: 12px 14px;
      border: 1px solid var(--rule);
      background: rgba(0,0,0,0.02);
      text-align: center;
    }
    .stamp-title {
      font-size: 15px;
      font-weight: 800;
      color: var(--ink);
      letter-spacing: 0.06em;
    }
    .stamp-comment {
      margin-top: 6px;
      font-size: 12px;
      color: var(--dim);
      font-style: italic;
    }

    /* 战报小票切换与预览区 */
    .ticket-section-title {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.05em;
      color: var(--dim);
      margin-bottom: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .ranking-svg-wrap {
      width: 100%;
      max-width: 420px;
      margin: 0 auto 12px;
      filter: drop-shadow(0 6px 14px rgba(0,0,0,0.12));
    }
    .ranking-svg-wrap svg { display: block; width: 100%; height: auto; }

    /* 全局风云榜对照列表 */
    .board-preview {
      margin-top: 18px;
      padding-top: 14px;
      border-top: 2px dashed var(--rule);
    }
    .board-preview-title {
      font-size: 12px;
      font-weight: 700;
      color: var(--dim);
      margin-bottom: 10px;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .board-preview-title a { color: var(--ink); text-decoration: underline; font-size: 11px; }
    .board-list { list-style: none; padding: 0; margin: 0; font-size: 12px; }
    .board-item {
      display: grid;
      grid-template-columns: 24px 1fr auto;
      gap: 8px;
      padding: 6px 0;
      border-bottom: 1px dotted var(--rule);
      align-items: center;
    }
    .board-item:last-child { border-bottom: 0; }
    .board-item.is-me {
      font-weight: 700;
      color: var(--hot);
      background: rgba(200, 50, 30, 0.06);
      padding: 6px 4px;
      border-radius: 2px;
    }
    .board-rk { color: var(--dim); font-size: 11px; }
    .board-who { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .board-val { font-variant-numeric: tabular-nums; font-weight: 600; }

    .usage-notice { max-width: 760px; margin: 0 auto 18px; font-size: 14px; line-height: 1.7; text-align: center; }
    .page-footer { margin-top: 26px; font-size: 11px; color: var(--dim); text-align: center; }
  </style>
</head>
<body>

  <header class="brand-header">
    <img src="${LOGO_DATA_URI}" alt="Token Carbon Logo" class="brand-logo" width="52" height="52">
    <div class="brand-text">
      <div class="brand-name">Token Carbon</div>
      <div class="brand-sub">${isZh ? 'Vibe Coding 碳足迹结算 & 天梯战报' : 'AI Coding Carbon Footprint & Leaderboard'}</div>
    </div>
  </header>

  ${warnings ? `<p role="status" class="usage-notice">${isZh ? '部分记录读取失败，统计可能偏低。' : 'Some records could not be read. Totals may be low. '}${escapeHtml(warnings)}</p>` : ''}
  ${missing ? `<p class="usage-notice">${escapeHtml(emptyHint)}</p>` : ''}
  <main class="workbench">
    <!-- 左栏：原始碳排小票 -->
    <div class="col-receipt">
      <div class="receipt-wrap" id="receiptContainer">
        ${svg}
      </div>

      <div class="actions">
        <button class="btn btn-main" id="btnPng">${w.save}</button>
        <button class="btn" id="btnSvg">${w.svg}</button>
        <button class="btn" id="btnCopyImg"><span id="btnCopyImgLabel">${w.copyImg}</span></button>
        <button class="btn" id="btnCopy"><span id="btnCopyLabel">${w.copy}</span></button>
        <button class="btn" id="btnLang">${w.switchLang}</button>
      </div>
    </div>

    <!-- 右栏：排位情况与战报卡 -->
    <div class="col-ranking">
      <div class="slip">
        <div class="panel-head">
          <div class="user-badge">
            <img src="${LOGO_DATA_URI}" alt="" class="user-avatar" id="userAvatar">
            <div>
              <div class="user-handle">${login ? `@${escapeHtml(login)}` : (isZh ? '本地开发者' : 'Local Developer')}</div>
              <div style="font-size:11px; color:var(--dim);">${escapeHtml(periodSubtitle)}</div>
            </div>
          </div>
          <span class="tag-listed${isSubmitted ? '' : ' tag-local'}">${isSubmitted ? (isZh ? '已上榜' : 'LISTED') : (isZh ? '本地预览' : 'LOCAL')}</span>
        </div>

        ${rankAll ? `
        <div class="rank-hero">
          <div class="rank-hero-label">${isZh ? `${season} 年度当前总排位` : `${season} ANNUAL STANDING`}</div>
          <div class="rank-hero-num">NO. ${String(rankAll).padStart(2, '0')}</div>
          ${beatVal !== null ? `<div class="rank-beat">${isZh ? `⚡ 超过本榜 ${beatVal}% 的参与者` : `⚡ Ahead of ${beatVal}% on this board`}</div>` : ''}
          ${rankSubtext ? `<div class="rank-subtext">${escapeHtml(rankSubtext)}</div>` : ''}
        </div>
        ` : isSubmitted ? `
        <div class="rank-hero">
          <div class="rank-hero-label">${isZh ? `${season} 年度排位状态` : `${season} STANDING`}</div>
          <div class="rank-hero-num" style="font-size:26px; padding:8px 0;">${isZh ? '已上榜' : 'LISTED'}</div>
          <div class="rank-subtext">${totalUsers ? (isZh ? `榜上共 ${totalUsers} 人，大榜仅显示前 100 位` : `${totalUsers} people on board — top 100 shown`) : ''}</div>
        </div>
        ` : `
        <div class="rank-hero">
          <div class="rank-hero-label">${isZh ? '天梯排位状态' : 'LEADERBOARD STATUS'}</div>
          <div class="rank-hero-num" style="font-size:24px; color:var(--dim); padding:10px 0;">${isZh ? '尚未公布排位' : 'NOT SUBMITTED'}</div>
          <div class="rank-subtext">${missing ? escapeHtml(t.appBreakdown.empty) : isZh ? '无需登录即可保存小票。自愿公开年度汇总可运行 npx token-carbon@latest --submit --web' : 'Save locally without signing in. To publish your yearly summary, run npx token-carbon@latest --submit --web'}</div>
        </div>
        `}

        <div class="stamp-box">
          <div class="stamp-title">【 ${escapeHtml(verdict.title)} 】</div>
          <div class="stamp-comment">"${escapeHtml(verdict.comment)}"</div>
        </div>

        <!-- 同风格排名榜单小票 -->
        <div class="ticket-section-title">
          <span>${isZh ? '同风格专属排名小票' : 'Ranking Receipt Card'}</span>
          <span style="font-size:11px; color:var(--dim);">${isZh ? '可直接复制或存图分享' : 'Ready to share'}</span>
        </div>

        <div class="ranking-svg-wrap" id="rankingSvgContainer">
          ${rankingSvg}
        </div>

        <div class="actions" style="margin-top: 10px;">
          <button class="btn btn-main btn-sm" id="btnRankingPng">${isZh ? '保存战报图片' : 'Save Ranking PNG'}</button>
          <button class="btn btn-sm" id="btnRankingCopyImg"><span id="btnRankingCopyImgLabel">${isZh ? '复制战报图片' : 'Copy Ranking Image'}</span></button>
          <button class="btn btn-sm" id="btnRankingSvg">${isZh ? '下载战报 SVG' : 'Download SVG'}</button>
        </div>

        <!-- 实时榜单前列快照 -->
        <div class="board-preview">
          <div class="board-preview-title">
            <span>${isZh ? '年度榜前 10 · 缓存可能延迟' : 'ANNUAL TOP 10 · CACHED'}</span>
            <a href="https://tokencarbon.si/#board" target="_blank" rel="noopener noreferrer">${isZh ? '查看完整榜单 →' : 'View Full Board →'}</a>
          </div>
          <ol class="board-list" id="boardList">
            ${offline
              ? `<li class="board-item" style="color:var(--dim); grid-template-columns:1fr;">${isZh ? '本地预览（--no-submit 或 --dry-run），未联网加载榜单' : 'Local preview (--no-submit or --dry-run). Board requests disabled.'}</li>`
              : isSubmitted
                ? `<li class="board-item" style="color:var(--dim); grid-template-columns:1fr;">${isZh ? '加载天梯数据中…' : 'Loading board data…'}</li>`
                : `<li class="board-item" style="color:var(--dim); grid-template-columns:1fr auto;"><span>${isZh ? '默认纯本地展示，不主动联网' : 'Local-only by default (no auto network fetch)'}</span><button type="button" class="btn btn-sm" id="btnLoadBoard">${isZh ? '加载 TOP 10' : 'Load Top 10'}</button></li>`
            }
          </ol>
        </div>
      </div>
    </div>
  </main>

  <p class="page-footer">${escapeHtml(w.note)}</p>

  <script>
    const asciiText = ${safeJsonForScript(ascii)};
    const myLogin = ${safeJsonForScript(login)};
    const isOffline = ${safeJsonForScript(offline)};
    const autoLoadBoard = ${safeJsonForScript(isSubmitted && !offline)};

    // Rasterize any SVG container to a hi-dpi PNG blob
    function renderSvgToPngBlob(containerSelector) {
      return new Promise((resolve, reject) => {
        const svgEl = document.querySelector(containerSelector + ' svg');
        if (!svgEl) return reject(new Error('no svg'));
        const svgData = new XMLSerializer().serializeToString(svgEl);
        const url = URL.createObjectURL(new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' }));
        const img = new Image();
        img.onload = () => {
          const scale = 2;
          const canvas = document.createElement('canvas');
          const w = svgEl.viewBox?.baseVal?.width  || parseFloat(svgEl.getAttribute('width'))  || 460;
          const h = svgEl.viewBox?.baseVal?.height || parseFloat(svgEl.getAttribute('height')) || 700;
          canvas.width = w * scale; canvas.height = h * scale;
          const ctx = canvas.getContext('2d');
          ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
          URL.revokeObjectURL(url);
          canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('toBlob'))), 'image/png');
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('svg_load')); };
        img.src = url;
      });
    }

    const flashTimers = {};
    function flash(id, msg) {
      const lbl = document.getElementById(id);
      if (!lbl) return;
      if (!(id in flashTimers)) flashTimers[id] = { orig: lbl.textContent, timer: 0 };
      const st = flashTimers[id];
      clearTimeout(st.timer);
      lbl.textContent = msg;
      st.timer = setTimeout(() => { lbl.textContent = st.orig; }, 1800);
    }

    // 1. Left Receipt Actions
    document.getElementById('btnSvg').addEventListener('click', () => {
      const svgEl = document.querySelector('#receiptContainer svg');
      const blob = new Blob([svgEl.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'token-carbon-receipt.svg'; a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('btnPng').addEventListener('click', async () => {
      try {
        const url = URL.createObjectURL(await renderSvgToPngBlob('#receiptContainer'));
        const a = document.createElement('a');
        a.href = url; a.download = 'token-carbon-receipt.png'; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch { alert(${safeJsonForScript(isZh ? '图片导出失败，请试试下载 SVG。' : 'Export failed. Try downloading the SVG.')}); }
    });

    document.getElementById('btnCopyImg').addEventListener('click', async () => {
      try {
        if (!navigator.clipboard || !window.ClipboardItem) throw new Error('unsupported');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': renderSvgToPngBlob('#receiptContainer') })]);
        flash('btnCopyImgLabel', ${JSON.stringify(w.copied)});
      } catch {
        flash('btnCopyImgLabel', ${JSON.stringify(w.copyFailed)});
      }
    });

    document.getElementById('btnCopy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(asciiText);
        flash('btnCopyLabel', ${JSON.stringify(w.copied)});
      } catch {
        flash('btnCopyLabel', ${JSON.stringify(w.copyFailed)});
      }
    });

    // 2. Right Ranking Ticket Actions
    document.getElementById('btnRankingSvg').addEventListener('click', () => {
      const svgEl = document.querySelector('#rankingSvgContainer svg');
      const blob = new Blob([svgEl.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'token-carbon-ranking-card.svg'; a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('btnRankingPng').addEventListener('click', async () => {
      try {
        const url = URL.createObjectURL(await renderSvgToPngBlob('#rankingSvgContainer'));
        const a = document.createElement('a');
        a.href = url; a.download = 'token-carbon-ranking-card.png'; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch { alert(${safeJsonForScript(isZh ? '图片导出失败，请试试下载 SVG。' : 'Export failed. Try downloading the SVG.')}); }
    });

    document.getElementById('btnRankingCopyImg').addEventListener('click', async () => {
      try {
        if (!navigator.clipboard || !window.ClipboardItem) throw new Error('unsupported');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': renderSvgToPngBlob('#rankingSvgContainer') })]);
        flash('btnRankingCopyImgLabel', ${JSON.stringify(w.copied)});
      } catch {
        flash('btnRankingCopyImgLabel', ${JSON.stringify(w.copyFailed)});
      }
    });

    // 3. Language toggle
    document.getElementById('btnLang').addEventListener('click', () => {
      const u = new URL(window.location);
      const cur = u.searchParams.get('lang') || '${lang}';
      u.searchParams.set('lang', cur === 'zh' ? 'en' : 'zh');
      window.location.href = u.toString();
    });

    // 4. Fetch Global Top 10 Snapshot from local proxy /api/top (safe DOM construction, opt-in unless submitted)
    function setBoardNote(msg) {
      const listEl = document.getElementById('boardList');
      const li = document.createElement('li');
      li.className = 'board-item';
      li.style.color = 'var(--dim)';
      li.style.gridTemplateColumns = '1fr';
      li.textContent = msg;
      listEl.replaceChildren(li);
    }

    async function loadBoardPreview() {
      if (isOffline) return;
      const listEl = document.getElementById('boardList');
      setBoardNote(${safeJsonForScript(isZh ? '加载天梯数据中…' : 'Loading board data…')});
      try {
        const res = await fetch('/api/top');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        if (data.offline) {
          setBoardNote(${safeJsonForScript(isZh ? '本地预览（--no-submit 或 --dry-run），未联网加载榜单' : 'Local preview (--no-submit or --dry-run). Board requests disabled.')});
          return;
        }
        const topList = (data.boards && data.boards.all) ? data.boards.all.slice(0, 10) : [];
        if (!topList.length) {
          setBoardNote(${safeJsonForScript(isZh ? '暂无上榜用户' : 'No records yet')});
          return;
        }

        const items = topList.map(u => {
          const isMe = myLogin && (String(u.login || '').toLowerCase() === myLogin.toLowerCase());
          const li = document.createElement('li');
          li.className = 'board-item' + (isMe ? ' is-me' : '');

          const rk = document.createElement('span');
          rk.className = 'board-rk';
          rk.textContent = '#' + u.rank;

          const who = document.createElement('span');
          who.className = 'board-who';
          who.textContent = (isMe ? '👉 ' : '') + '@' + (u.login || '') + (isMe ? ${safeJsonForScript(isZh ? ' (我)' : ' (YOU)')} : '');

          const val = document.createElement('span');
          val.className = 'board-val';
          val.textContent = (u.kwh > 0 && u.kwh < 0.01 ? '<0.01' : Number(u.kwh).toFixed(2)) + ' kWh';

          li.append(rk, who, val);
          return li;
        });
        listEl.replaceChildren(...items);
      } catch (err) {
        setBoardNote(${safeJsonForScript(isZh ? '榜单数据未连上，访问线上官网查看' : 'Could not load board preview')});
      }
    }

    if (autoLoadBoard) {
      loadBoardPreview();
    } else {
      document.getElementById('btnLoadBoard')?.addEventListener('click', () => loadBoardPreview());
    }
  </script>
</body>
</html>`;
}
