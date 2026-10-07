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

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${t.header.storeName} - Vibe Carbon</title>
  <style>
    :root {
      --bg: #121316;
      --card-bg: #1e2025;
      --text: #e2e8f0;
      --accent: #10b981;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
      display: flex;
      flex-direction: column;
      align-items: center;
      min-height: 100vh;
      padding: 30px 16px;
    }
    .toolbar {
      display: flex;
      gap: 12px;
      margin-bottom: 24px;
      flex-wrap: wrap;
      justify-content: center;
    }
    button, a.btn {
      background: #272a30;
      color: #fff;
      border: 1px solid #3f444e;
      padding: 10px 18px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 14px;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      text-decoration: none;
      transition: all 0.2s;
    }
    button:hover, a.btn:hover {
      background: #363b44;
      border-color: #555c69;
    }
    button.primary {
      background: #059669;
      border-color: #10b981;
    }
    button.primary:hover {
      background: #047857;
    }
    .receipt-container {
      max-width: 480px;
      width: 100%;
      display: flex;
      justify-content: center;
      filter: drop-shadow(0 20px 25px rgba(0, 0, 0, 0.45));
    }
    .receipt-container svg {
      width: 100%;
      height: auto;
      border-radius: 2px;
    }
    .footer-tip {
      margin-top: 24px;
      font-size: 12px;
      color: #71717a;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="primary" id="btnPng">💾 保存为 PNG</button>
    <button id="btnSvg">📄 下载 SVG</button>
    <button id="btnCopy">📋 复制纯文本</button>
    <button id="btnLang">🌐 ${lang === 'zh' ? 'English' : '中文'}</button>
  </div>

  <div class="receipt-container" id="receiptContainer">
    ${svg}
  </div>

  <div class="footer-tip">
    ${t.footer.disclaimer} · Vibe Carbon
  </div>

  <script>
    const asciiText = ${JSON.stringify(ascii)};

    // 下载 SVG
    document.getElementById('btnSvg').addEventListener('click', () => {
      const svgEl = document.querySelector('#receiptContainer svg');
      const blob = new Blob([svgEl.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'vibe-carbon-receipt.svg';
      a.click();
      URL.revokeObjectURL(url);
    });

    // 保存为 PNG (高分辨率 Canvas 绘制)
    document.getElementById('btnPng').addEventListener('click', () => {
      const svgEl = document.querySelector('#receiptContainer svg');
      const svgData = new XMLSerializer().serializeToString(svgEl);
      const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        const scale = 2; // 2x 超清导出
        const canvas = document.createElement('canvas');
        const svgW = svgEl.viewBox?.baseVal?.width || parseFloat(svgEl.getAttribute('width')) || 480;
        const svgH = svgEl.viewBox?.baseVal?.height || parseFloat(svgEl.getAttribute('height')) || 900;
        canvas.width = svgW * scale;
        canvas.height = svgH * scale;
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = 'vibe-carbon-receipt.png';
        a.click();
      };
      img.src = url;
    });

    // 复制 ASCII 文本
    document.getElementById('btnCopy').addEventListener('click', async () => {
      await navigator.clipboard.writeText(asciiText);
      alert('已复制字符小票到剪贴板！');
    });

    // 切换语言
    document.getElementById('btnLang').addEventListener('click', () => {
      const u = new URL(window.location);
      const current = u.searchParams.get('lang') || '${lang}';
      u.searchParams.set('lang', current === 'zh' ? 'en' : 'zh');
      window.location.href = u.toString();
    });
  </script>
</body>
</html>`;
}
