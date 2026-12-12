import { wrapText, formatLocalDateTime } from './ascii-receipt.mjs';
import { CONSTANTS } from '../engine/physics.mjs';

/**
 * 矢量 SVG 热敏小票生成器
 * 纯原生矢量渲染，Receiptify 等宽复古热敏纸风格，可无损缩放保存或转 PNG。
 */

function escapeXml(unsafe) {
  if (unsafe === undefined || unsafe === null) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * 渲染 SVG 格式热敏小票
 * @param {Object} data - 包含 registry, physics, equivalents, i18n
 * @returns {string} SVG 文本
 */
export function renderSvgReceipt(data) {
  const { registry, physics, equivalents, i18n } = data;
  const { t, lang } = i18n;

  const width = 480;
  const padding = 24;
  const contentWidth = width - padding * 2;

  // 动态计算元素行并构建 svg 节点
  const rows = [];
  let currentY = 50;

  function addRow(type, payload) {
    rows.push({ type, y: currentY, ...payload });
    currentY += (payload.gap || 20);
  }

  // Header
  addRow('center', { text: t.header.storeName, size: 18, weight: 'bold', gap: 24 });
  if (t.header.storeBranch) addRow('center', { text: t.header.storeBranch, size: 12, fill: '#666', gap: 20 });
  addRow('divider', { style: 'double', gap: 18 });

  const nowStr = formatLocalDateTime(data.printedAt);
  const orderId = `VC-${Math.abs(physics.tokens.total).toString(16).toUpperCase().padStart(8, '0')}`;
  const periodLabel = lang === 'zh' ? registry.timeFilter.labelZh : registry.timeFilter.label;

  addRow('twoEnds', { left: `${t.header.orderNo}:`, right: orderId, size: 12, gap: 18 });
  addRow('twoEnds', { left: `${t.header.filterRange}:`, right: periodLabel, size: 12, gap: 18 });
  addRow('twoEnds', { left: `${t.header.dateTime}:`, right: nowStr, size: 12, gap: 18 });
  addRow('twoEnds', { left: `${t.header.cashier}:`, right: t.header.cashierName, size: 12, gap: 20 });
  addRow('divider', { style: 'dash', gap: 18 });

  // Table header
  addRow('twoEnds', { left: `${t.table.item} / ${t.table.qty}`, right: t.table.cost, size: 12, weight: 'bold', gap: 18 });
  addRow('divider', { style: 'dash', gap: 18 });

  const fmtTok = (n) => n.toLocaleString('en-US');
  const fmtWh = (wh) => (wh < 1000 ? `${wh.toFixed(1)} Wh` : `${(wh / 1000).toFixed(2)} kWh`);

  const inWh = (physics.tokens.uncachedInput * CONSTANTS.K_IN_WH_PER_1K) / 1000;
  const outWh = (physics.tokens.output * CONSTANTS.K_OUT_WH_PER_1K) / 1000;
  const cReadWh = (physics.tokens.cacheRead * CONSTANTS.K_CACHE_READ_WH_PER_1K) / 1000;
  const cWriteWh = (physics.tokens.cacheWrite * CONSTANTS.K_CACHE_WRITE_WH_PER_1K) / 1000;

  addRow('twoEnds', { left: `${t.table.inputPrompt} (${fmtTok(physics.tokens.uncachedInput)})`, right: fmtWh(inWh), size: 12, gap: 18 });
  addRow('twoEnds', { left: `${t.table.outputCompletion} (${fmtTok(physics.tokens.output)})`, right: fmtWh(outWh), size: 12, gap: 18 });
  if (physics.tokens.cacheRead > 0) {
    addRow('twoEnds', { left: `${t.table.cacheRead} (${fmtTok(physics.tokens.cacheRead)})`, right: fmtWh(cReadWh), size: 12, gap: 18 });
  }
  if (physics.tokens.cacheWrite > 0) {
    addRow('twoEnds', { left: `${t.table.cacheWrite} (${fmtTok(physics.tokens.cacheWrite)})`, right: fmtWh(cWriteWh), size: 12, gap: 18 });
  }
  addRow('divider', { style: 'dash', gap: 18 });
  addRow('twoEnds', { left: t.table.totalTokens, right: `${fmtTok(physics.tokens.total)} TOK`, size: 13, weight: 'bold', gap: 24 });

  // Physics section
  addRow('center', { text: t.physics.sectionTitle, size: 13, weight: 'bold', fill: '#0284c7', gap: 20 });
  addRow('twoEnds', { left: t.physics.itEnergy, right: `${physics.energy.itKwh.toFixed(3)} kWh`, size: 12, gap: 18 });
  addRow('twoEnds', { left: t.physics.pueEnergy, right: `${physics.energy.facilityKwh.toFixed(3)} kWh`, size: 12, weight: 'bold', gap: 18 });
  addRow('twoEnds', { left: t.physics.jouleHeat, right: `${physics.energy.megaJoules.toFixed(2)} MJ`, size: 12, gap: 18 });
  addRow('twoEnds', { left: t.physics.calories, right: `${physics.energy.kcal.toFixed(1)} kcal`, size: 12, gap: 18 });
  addRow('twoEnds', { left: t.physics.carbonEmission, right: `${physics.carbon.kg.toFixed(3)} kg CO2e`, size: 13, weight: 'bold', fill: '#dc2626', gap: 24 });

  // Equivalents section
  addRow('center', { text: t.equivalents.sectionTitle, size: 13, weight: 'bold', fill: '#d97706', gap: 20 });
  addRow('twoEnds', { left: `· ${t.equivalents.kettles}:`, right: `${equivalents.kettles.formatted} ${t.equivalents.units.kettles}`, size: 12, gap: 18 });
  addRow('twoEnds', { left: `· ${t.equivalents.carTrip}:`, right: `${equivalents.carKm.formatted} km`, size: 12, gap: 18 });
  addRow('twoEnds', { left: `· ${t.equivalents.a320Whole}:`, right: equivalents.a320.formattedWhole, size: 12, gap: 18 });
  addRow('twoEnds', { left: `· ${t.equivalents.a320Passenger}:`, right: equivalents.a320.formattedPassenger, size: 12, gap: 18 });
  addRow('twoEnds', { left: `· ${t.equivalents.treeAbsorption}:`, right: `${equivalents.trees.formattedYears} ${t.equivalents.units.treeYears}`, size: 12, gap: 18 });
  addRow('twoEnds', { left: `· ${t.equivalents.phoneCharges}:`, right: `${equivalents.phoneCharges.formatted} ${t.equivalents.units.charges}`, size: 12, gap: 18 });
  if (equivalents.savings.kwh > 0) {
    addRow('twoEnds', { left: `· ${t.equivalents.cacheSaved}:`, right: `${equivalents.savings.formattedKwh} kWh`, size: 12, fill: '#16a34a', gap: 18 });
  }
  addRow('gap', { gap: 10 });

  // Tools section
  addRow('center', { text: t.appBreakdown.sectionTitle, size: 13, weight: 'bold', gap: 20 });
  let shownApps = 0;
  for (const [appKey, stat] of Object.entries(registry.byApp)) {
    if (stat.total > 0) {
      shownApps++;
      const appName = t.appBreakdown[appKey] || appKey;
      const share = ((stat.total / Math.max(1, physics.tokens.total)) * 100).toFixed(1);
      addRow('twoEnds', { left: `${appName} (${stat.turns})`, right: `${fmtTok(stat.total)} (${share}%)`, size: 11, gap: 16 });
    }
  }
  if (shownApps === 0 && t.appBreakdown.empty) {
    addRow('center', { text: t.appBreakdown.empty, size: 11, fill: '#777', gap: 18 });
  }
  addRow('gap', { gap: 10 });

  // Verdict
  const totalTok = physics.tokens.total;
  let chosenVerdict = t.verdicts[t.verdicts.length - 1];
  for (const v of t.verdicts) {
    if (totalTok < v.threshold) {
      chosenVerdict = v;
      break;
    }
  }

  if (!totalTok) chosenVerdict = { title: t.appBreakdown.noVerdict, comment:
    registry.timeFilter?.isAll ? t.appBreakdown.emptyHintAll : t.appBreakdown.emptyHint };
  addRow('divider', { style: 'dash', gap: 18 });
  addRow('center', { text: `[ ${chosenVerdict.title} ]`, size: 14, weight: 'bold', fill: '#b45309', gap: 22 });

  // 单行视觉宽度不超过 38，不超出 480px 纸张边界
  const commentLines = wrapText(chosenVerdict.comment, 38, (s) => [...s].reduce((w, c) => w + (c.charCodeAt(0) > 127 ? 2 : 1), 0));

  for (let i = 0; i < commentLines.length; i++) {
    const isLast = i === commentLines.length - 1;
    addRow('center', { text: commentLines[i], size: 11, fill: '#444', gap: isLast ? 24 : 18 });
  }

  addRow('divider', { style: 'dash', gap: 42 });

  // Barcode
  addRow('barcode', { orderId, gap: 32 });

  // Mandatory footer
  if (t.footer.disclaimer) addRow('center', { text: `* ${t.footer.disclaimer} *`, size: 12, weight: 'bold', fill: '#111', gap: 20 });
  addRow('center', { text: t.footer.slogan, size: 11, fill: '#666', gap: 20 });

  const totalHeight = currentY + 30;

  // 锯齿撕纸边 SVG Path
  const toothWidth = 10;
  const toothHeight = 6;
  const teethCount = Math.floor(width / toothWidth);

  let topTeeth = `M 0,0 `;
  for (let i = 0; i < teethCount; i++) {
    topTeeth += `L ${i * toothWidth + toothWidth / 2},${toothHeight} L ${(i + 1) * toothWidth},0 `;
  }
  topTeeth += `L ${width},0 L ${width},${totalHeight} `;

  let bottomTeeth = '';
  for (let i = teethCount - 1; i >= 0; i--) {
    bottomTeeth += `L ${(i + 1) * toothWidth},${totalHeight} L ${i * toothWidth + toothWidth / 2},${totalHeight - toothHeight} L ${i * toothWidth},${totalHeight} `;
  }

  const paperPath = `${topTeeth} ${bottomTeeth} Z`;

  // 生成 SVG 节点
  const nodes = rows.map(r => {
    switch (r.type) {
      case 'center':
        return `<text x="${width / 2}" y="${r.y}" text-anchor="middle" font-size="${r.size}" font-weight="${r.weight || 'normal'}" fill="${r.fill || '#111'}" font-family="ui-monospace, monospace, 'Courier New'">${escapeXml(r.text)}</text>`;
      case 'twoEnds':
        return `
          <text x="${padding}" y="${r.y}" text-anchor="start" font-size="${r.size}" font-weight="${r.weight || 'normal'}" fill="${r.fill || '#111'}" font-family="ui-monospace, monospace, 'Courier New'">${escapeXml(r.left)}</text>
          <text x="${width - padding}" y="${r.y}" text-anchor="end" font-size="${r.size}" font-weight="${r.weight || 'normal'}" fill="${r.fill || '#111'}" font-family="ui-monospace, monospace, 'Courier New'">${escapeXml(r.right)}</text>
        `;
      case 'wrapText':
        return `<text x="${width / 2}" y="${r.y}" text-anchor="middle" font-size="${r.size}" fill="${r.fill || '#444'}" font-family="ui-monospace, monospace, 'Courier New'">${escapeXml(r.text)}</text>`;
      case 'divider':
        const strokeDash = r.style === 'dash' ? 'stroke-dasharray="4,4"' : '';
        const strokeWidth = r.style === 'double' ? '2' : '1';
        return `<line x1="${padding}" y1="${r.y}" x2="${width - padding}" y2="${r.y}" stroke="#999" stroke-width="${strokeWidth}" ${strokeDash} />`;
      case 'barcode':
        let rects = '';
        let bx;
        const barH = 28;
        const pattern = [3,1,1,2,2,1,3,1,2,2,1,3,2,1,1,3,1,2,3,1,1,2,2,1,3,1,2,2,1,3,2,1,1,3,1,2];
        bx = Math.round((width - pattern.reduce((sum, n) => sum + n + 2, 0)) / 2);
        for (let i = 0; i < pattern.length; i++) {
          const w = pattern[i];
          if (i % 2 === 0) {
            rects += `<rect x="${bx}" y="${r.y - barH}" width="${w}" height="${barH}" fill="#222" />`;
          }
          bx += w + 2;
        }
        return `
          <g>
            ${rects}
            <text x="${width / 2}" y="${r.y + 14}" text-anchor="middle" font-size="10" fill="#666" font-family="monospace">${escapeXml(r.orderId)}</text>
          </g>
        `;
      default:
        return '';
    }
  }).map(node => node.trimEnd()).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalHeight}" width="${width}" height="${totalHeight}">
  <defs>
    <filter id="paper-shadow" x="-5%" y="-5%" width="110%" height="110%">
      <feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#000000" flood-opacity="0.12" />
    </filter>
  </defs>
  <style>
    text { font-family: 'JetBrains Mono', 'Courier New', ui-monospace, monospace, sans-serif; }
  </style>
  <!-- 背景纸张与撕边 -->
  <path d="${paperPath}" fill="#faf9f6" filter="url(#paper-shadow)" stroke="#eae8e2" stroke-width="1" />
  <!-- 小票内容 -->
  ${nodes}
</svg>`;
}
