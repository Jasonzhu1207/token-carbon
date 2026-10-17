import { renderSvgReceipt } from './svg-receipt.mjs';
import { renderAsciiReceipt } from './ascii-receipt.mjs';
import { FAVICON_DATA_URI, LOGO_DATA_URI } from './logo-assets.mjs';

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
      --ink:  #1c1b18;
      --dim:  #77736a;
      --rule: #b9b4a8;
      --hot:  #c8321e;
      --mono: ui-monospace, "SF Mono", "JetBrains Mono", Consolas, "Courier New", "Noto Sans Mono CJK SC", "Microsoft YaHei", monospace;
    }
    @media (prefers-color-scheme: dark) { :root { --desk: #1a1916; --ink: #ece8de; --dim: #8d897f; --rule: #4a483f; } }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      background: var(--desk);
      color: var(--ink);
      font: 13px/1.5 var(--mono);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 32px 16px 56px;
    }

    .brand-header {
      display: flex;
      flex-direction: column;
      align-items: center;
      margin-bottom: 22px;
      text-align: center;
      gap: 6px;
    }
    .brand-logo {
      display: block;
      width: 58px;
      height: 58px;
      filter: drop-shadow(0 6px 14px rgba(0,0,0,0.18));
      user-select: none;
      transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .brand-logo:hover {
      transform: translateY(-2px) scale(1.05);
    }
    .brand-text {
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .brand-name {
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--ink);
    }
    .brand-sub {
      font-size: 11px;
      color: var(--dim);
      letter-spacing: 0.04em;
    }

    .receipt-wrap {
      max-width: 480px;
      width: 100%;
      filter: drop-shadow(0 14px 22px rgba(0,0,0,0.28));
    }
    .receipt-wrap svg { display: block; width: 100%; height: auto; }

    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 10px;
      margin-top: 28px;
    }
    .btn {
      font: inherit;
      color: var(--ink);
      background: transparent;
      border: 1px solid var(--ink);
      padding: 7px 14px;
      cursor: pointer;
    }
    .btn:hover { background: var(--ink); color: var(--desk); }
    .btn:focus-visible { outline: 2px solid var(--hot); outline-offset: 2px; }
    .btn-main { background: var(--ink); color: var(--desk); }
    .btn-main:hover { background: var(--hot); border-color: var(--hot); color: #fff; }

    .page-footer { margin-top: 22px; font-size: 12px; color: var(--dim); text-align: center; }
  </style>
</head>
<body>

  <header class="brand-header">
    <img src="${LOGO_DATA_URI}" alt="Token Carbon Logo" class="brand-logo" width="58" height="58">
    <div class="brand-text">
      <div class="brand-name">Token Carbon</div>
      <div class="brand-sub">${lang === 'zh' ? 'Vibe Coding 碳足迹结算' : 'AI Coding Carbon Footprint'}</div>
    </div>
  </header>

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

  <p class="page-footer">${w.note}</p>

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

    // Rasterize the receipt SVG to a PNG blob (2× hi-dpi); shared by Save PNG and Copy image
    function renderPngBlob() {
      return new Promise((resolve, reject) => {
        const svgEl = document.querySelector('#receiptContainer svg');
        const svgData = new XMLSerializer().serializeToString(svgEl);
        const url = URL.createObjectURL(new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' }));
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
          canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('toBlob'))), 'image/png');
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('svg')); };
        img.src = url;
      });
    }

    // Save PNG
    document.getElementById('btnPng').addEventListener('click', async () => {
      try {
        const url = URL.createObjectURL(await renderPngBlob());
        const a = document.createElement('a');
        a.href = url; a.download = 'token-carbon.png'; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {}
    });

    // Transient label feedback on a copy button
    const flashTimers = {};
    function flash(id, msg) {
      const lbl = document.getElementById(id);
      if (!(id in flashTimers)) flashTimers[id] = { orig: lbl.textContent, timer: 0 };
      const st = flashTimers[id];
      clearTimeout(st.timer);
      lbl.textContent = msg;
      st.timer = setTimeout(() => { lbl.textContent = st.orig; }, 1800);
    }

    // Copy the receipt as an image. The blob is passed as a promise so the clipboard write
    // starts inside the click gesture (Safari requires it); needs a secure context (localhost is).
    document.getElementById('btnCopyImg').addEventListener('click', async () => {
      try {
        if (!navigator.clipboard || !window.ClipboardItem) throw new Error('unsupported');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': renderPngBlob() })]);
        flash('btnCopyImgLabel', ${JSON.stringify(w.copied)});
      } catch {
        flash('btnCopyImgLabel', ${JSON.stringify(w.copyFailed)});
      }
    });

    // Copy ASCII text
    document.getElementById('btnCopy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(asciiText);
        flash('btnCopyLabel', ${JSON.stringify(w.copied)});
      } catch {}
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

