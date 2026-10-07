import { renderSvgReceipt } from './svg-receipt.mjs';
import { renderAsciiReceipt } from './ascii-receipt.mjs';

/**
 * 生成单文件自包含 Web 视图 HTML
 * @param {Object} data - 包含 registry, physics, equivalents, i18n
 * @returns {string} HTML 字符串
 */
export function renderHtmlTemplate(data) {
  const { i18n } = data;
  const { t, lang } = i18n;
  const svg = renderSvgReceipt(data);
  const ascii = renderAsciiReceipt(data, { noColor: true });

  const btnSave   = lang === 'zh' ? '存为 PNG' : 'Save PNG';
  const btnSvg    = lang === 'zh' ? '下载 SVG' : 'Download SVG';
  const btnCopy   = lang === 'zh' ? '复制文本' : 'Copy text';
  const btnLang   = lang === 'zh' ? 'English'  : '中文';
  const copied    = lang === 'zh' ? '已复制' : 'Copied';
  const copyDone  = lang === 'zh' ? '已复制到剪贴板' : 'Copied to clipboard';

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${t.header.storeName} — Token Carbon</title>
  <style>
    :root {
      --bg:        #0d1117;
      --surface:   rgba(22, 27, 34, 0.85);
      --border:    rgba(48, 54, 61, 0.8);
      --text:      #e6edf3;
      --muted:     #7d8590;
      --accent:    #238636;
      --accent-hi: #2ea043;
      --btn-bg:    rgba(33, 38, 45, 0.9);
      --btn-hover: rgba(48, 54, 61, 0.95);
      --radius:    6px;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text",
                   "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 40px 16px 60px;
    }

    /* ── Toolbar ── */
    .toolbar {
      position: sticky;
      top: 16px;
      z-index: 10;
      display: flex;
      gap: 8px;
      margin-bottom: 32px;
      padding: 6px;
      background: var(--surface);
      backdrop-filter: blur(20px) saturate(180%);
      -webkit-backdrop-filter: blur(20px) saturate(180%);
      border: 1px solid var(--border);
      border-radius: 10px;
      box-shadow: 0 4px 24px rgba(0,0,0,0.4),
                  0 1px 0 rgba(255,255,255,0.04) inset;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 14px;
      height: 32px;
      background: transparent;
      color: var(--text);
      border: 1px solid transparent;
      border-radius: var(--radius);
      font-size: 13px;
      font-weight: 500;
      letter-spacing: 0.01em;
      cursor: pointer;
      text-decoration: none;
      white-space: nowrap;
      transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
      user-select: none;
      -webkit-user-select: none;
    }
    .btn:hover {
      background: var(--btn-hover);
      border-color: var(--border);
    }
    .btn:active {
      transform: scale(0.96);
      transition: transform 80ms ease;
    }

    /* Primary — GitHub green */
    .btn-primary {
      background: var(--accent);
      border-color: rgba(240, 246, 252, 0.1);
      color: #fff;
    }
    .btn-primary:hover {
      background: var(--accent-hi);
      border-color: rgba(240, 246, 252, 0.15);
    }

    /* Divider between groups */
    .toolbar-sep {
      width: 1px;
      background: var(--border);
      align-self: stretch;
      margin: 4px 2px;
      border-radius: 1px;
    }

    /* ── Receipt ── */
    .receipt-wrap {
      max-width: 480px;
      width: 100%;
      display: flex;
      justify-content: center;
      filter: drop-shadow(0 20px 40px rgba(0,0,0,0.6));
    }
    .receipt-wrap svg {
      width: 100%;
      height: auto;
      border-radius: 3px;
    }

    /* ── Footer ── */
    .page-footer {
      margin-top: 28px;
      font-size: 12px;
      color: var(--muted);
      text-align: center;
      letter-spacing: 0.01em;
    }

    /* SVG icons */
    .icon { display: block; flex-shrink: 0; }

    @media (prefers-reduced-motion: reduce) {
      .btn { transition: none; }
      .btn:active { transform: none; }
    }
  </style>
</head>
<body>

  <div class="toolbar" role="toolbar" aria-label="Actions">

    <!-- Save PNG (primary action) -->
    <button class="btn btn-primary" id="btnPng" title="${btnSave}">
      <svg class="icon" width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M11.854 9.146a.5.5 0 0 0-.708 0L8.5 11.793V2.5a.5.5 0 0 0-1 0v9.293L4.854 9.146a.5.5 0 1 0-.708.708l3.5 3.5a.5.5 0 0 0 .708 0l3.5-3.5a.5.5 0 0 0 0-.708z"/>
        <path d="M2 13.5a.5.5 0 0 1 .5-.5h11a.5.5 0 0 1 0 1h-11a.5.5 0 0 1-.5-.5z"/>
      </svg>
      ${btnSave}
    </button>

    <!-- Download SVG -->
    <button class="btn" id="btnSvg" title="${btnSvg}">
      <svg class="icon" width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path fill-rule="evenodd" d="M14 4.5V14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2h5.5L14 4.5zm-3 0A1.5 1.5 0 0 1 9.5 3V1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V4.5h-2z"/>
      </svg>
      ${btnSvg}
    </button>

    <div class="toolbar-sep" aria-hidden="true"></div>

    <!-- Copy ASCII -->
    <button class="btn" id="btnCopy" title="${btnCopy}">
      <svg class="icon" width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M4 1.5H3a2 2 0 0 0-2 2V14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3.5a2 2 0 0 0-2-2h-1v1h1a1 1 0 0 1 1 1V14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1h1v-1z"/>
        <path d="M9.5 1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-3a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h3zm-3-1A1.5 1.5 0 0 0 5 1.5v1A1.5 1.5 0 0 0 6.5 4h3A1.5 1.5 0 0 0 11 2.5v-1A1.5 1.5 0 0 0 9.5 0h-3z"/>
      </svg>
      <span id="btnCopyLabel">${btnCopy}</span>
    </button>

    <div class="toolbar-sep" aria-hidden="true"></div>

    <!-- Language toggle -->
    <button class="btn" id="btnLang" title="${btnLang}">
      <svg class="icon" width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M4.545 6.714 4.11 8H3l1.862-5h1.284L8 8H6.833l-.435-1.286H4.545zm1.634-.736L5.5 3.956h-.049l-.679 2.022H6.18z"/>
        <path d="M0 2a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v3h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-3H2a2 2 0 0 1-2-2V2zm2-1a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H2zm7.138 9.995c.193.301.402.583.63.846-.748.575-1.673 1.001-2.768 1.292.178.217.451.635.555.867 1.125-.359 2.08-.844 2.886-1.494.777.665 1.739 1.165 2.93 1.472.133-.254.414-.673.629-.89-1.125-.253-2.057-.694-2.82-1.284.681-.747 1.222-1.651 1.621-2.757H14v-.903h-3v-.657h-.975v.657h-3.021v.903h1.66c-.316.818-.74 1.545-1.284 2.146A5.95 5.95 0 0 1 7 13.252c.274.232.64.616.857.87a7.51 7.51 0 0 0 1.281-.858z"/>
      </svg>
      ${btnLang}
    </button>

  </div>

  <div class="receipt-wrap" id="receiptContainer">
    ${svg}
  </div>

  <p class="page-footer">Token Carbon &mdash; numbers are estimates</p>

  <script>
    const asciiText = ${JSON.stringify(ascii)};

    // Download SVG
    document.getElementById('btnSvg').addEventListener('click', () => {
      const svgEl = document.querySelector('#receiptContainer svg');
      const blob = new Blob([svgEl.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'token-carbon.svg'; a.click();
      URL.revokeObjectURL(url);
    });

    // Save PNG (2× hi-dpi)
    document.getElementById('btnPng').addEventListener('click', () => {
      const svgEl = document.querySelector('#receiptContainer svg');
      const svgData = new XMLSerializer().serializeToString(svgEl);
      const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const scale = 2;
        const canvas = document.createElement('canvas');
        const w = svgEl.viewBox?.baseVal?.width  || parseFloat(svgEl.getAttribute('width'))  || 480;
        const h = svgEl.viewBox?.baseVal?.height || parseFloat(svgEl.getAttribute('height')) || 900;
        canvas.width = w * scale; canvas.height = h * scale;
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = 'token-carbon.png'; a.click();
      };
      img.src = url;
    });

    // Copy ASCII text with transient label feedback
    document.getElementById('btnCopy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(asciiText);
        const lbl = document.getElementById('btnCopyLabel');
        const orig = lbl.textContent;
        lbl.textContent = '${copied}';
        setTimeout(() => { lbl.textContent = orig; }, 1800);
      } catch {
        alert('${copyDone}');
      }
    });

    // Language switch (preserves all other query params)
    document.getElementById('btnLang').addEventListener('click', () => {
      const u = new URL(window.location);
      const cur = u.searchParams.get('lang') || '${lang}';
      u.searchParams.set('lang', cur === 'zh' ? 'en' : 'zh');
      window.location.href = u.toString();
    });
  </script>
</body>
</html>`;
}

