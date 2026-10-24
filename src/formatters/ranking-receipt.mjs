import { wrapText } from './ascii-receipt.mjs';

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
 * 矢量 SVG 上榜排名战报小票生成器
 * @param {Object} data - 包含 physics, equivalents, i18n, submission 或 rankInfo, login
 * @returns {string} SVG 文本
 */
export function renderRankingSvgReceipt(data) {
  const { physics, equivalents, i18n, registry } = data;
  const lang = i18n?.lang || 'zh';
  const isZh = lang === 'zh';

  const sub = data.submission || data.rankInfo || {};
  const rank = sub.rank || {};
  const beat = sub.beat || {};
  const login = sub.login || (sub.session && sub.session.login) || 'AI Coder';
  const totalUsers = sub.totalUsers || 1;

  const rankAll = rank.all ?? sub.rankAll ?? null;
  const rank30d = rank.d30 ?? sub.rank30d ?? null;
  const beatVal = beat.all ?? sub.beatVal ?? (rankAll && totalUsers ? Number(Math.max(0, Math.min(100, ((totalUsers - rankAll) / totalUsers) * 100)).toFixed(1)) : 99.0);

  // Verdict
  const totalTokens = physics?.tokens?.total || 0;
  const verdicts = i18n?.t?.verdicts || [];
  const verdict = verdicts.find((v) => totalTokens < v.threshold) || verdicts[verdicts.length - 1] || { title: '赛博炼丹师', comment: 'AI 编程碳排实至名归。' };

  // App breakdown summary
  let topAppStr = '';
  if (registry?.byApp) {
    const apps = Object.entries(registry.byApp)
      .filter(([_, v]) => v.total > 0)
      .sort((a, b) => b[1].total - a[1].total);
    if (apps.length > 0) {
      const topAppName = i18n?.t?.appBreakdown?.[apps[0][0]] || apps[0][0];
      const pct = Math.round((apps[0][1].total / Math.max(1, totalTokens)) * 100);
      topAppStr = `${topAppName} (${pct}%)`;
    }
  }

  const width = 460;
  const padding = 24;
  const contentWidth = width - padding * 2;
  const rows = [];
  let currentY = 46;

  function addRow(type, payload) {
    rows.push({ type, y: currentY, ...payload });
    currentY += (payload.gap || 20);
  }

  // Header
  const titleText = isZh ? 'VIBE CODING 碳排放榜' : 'VIBE CODING CARBON BOARD';
  const subTitle = isZh ? '- 上榜认证战报 -' : '- RANKING RECEIPT -';
  addRow('center', { text: titleText, size: 16, weight: 'bold', gap: 20 });
  addRow('center', { text: subTitle, size: 12, fill: '#666', gap: 16 });
  addRow('divider', { style: 'double', gap: 18 });

  // Metadata
  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
  addRow('twoEnds', { left: isZh ? '上榜用户:' : 'CODER:', right: `@${login}`, size: 12, weight: 'bold', gap: 18 });
  addRow('twoEnds', { left: isZh ? '认证时间:' : 'TIMESTAMP:', right: `${nowStr} UTC`, size: 11, fill: '#555', gap: 18 });
  addRow('divider', { style: 'dash', gap: 18 });

  // Big Rank Block
  addRow('center', { text: isZh ? '[ 2026 年度排位 ]' : '[ 2026 ANNUAL STANDING ]', size: 12, weight: 'bold', fill: '#0284c7', gap: 24 });
  const rankStr = rankAll ? `NO. ${String(rankAll).padStart(2, '0')}` : 'TOP TIER';
  addRow('center', { text: rankStr, size: 34, weight: 'bold', fill: '#c8321e', gap: 32 });
  addRow('center', { text: isZh ? `>>> 击败了 ${beatVal}% 的 AI 程序员 <<<` : `>>> Beats ${beatVal}% of AI Coders <<<`, size: 13, weight: 'bold', fill: '#16a34a', gap: 18 });
  if (rank30d) {
    addRow('center', { text: isZh ? `( 近 30 天排位: NO. ${rank30d} · 样本 ${totalUsers} 人 )` : `( Last 30 Days: #${rank30d} · ${totalUsers} people )`, size: 11, fill: '#666', gap: 20 });
  } else {
    addRow('center', { text: isZh ? `( 榜上共 ${totalUsers} 人 )` : `( Total ${totalUsers} people on board )`, size: 11, fill: '#666', gap: 20 });
  }
  addRow('divider', { style: 'dash', gap: 20 });

  // Carbon Stats
  addRow('center', { text: isZh ? '--- 核心碳排战绩 ---' : '--- CARBON RECORD ---', size: 12, weight: 'bold', fill: '#666', gap: 18 });
  const fmtTok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} K` : String(n));
  const kwh = physics?.energy?.facilityKwh || 0;
  const kgCo2 = physics?.carbon?.kg || 0;

  addRow('twoEnds', { left: isZh ? '总耗电量:' : 'Total Energy:', right: `${kwh.toFixed(2)} kWh (${fmtTok(totalTokens)} TOK)`, size: 12, weight: 'bold', gap: 18 });
  addRow('twoEnds', { left: isZh ? '碳排放量:' : 'Carbon Emission:', right: `${kgCo2.toFixed(2)} kg CO2e`, size: 12, weight: 'bold', fill: '#c8321e', gap: 18 });
  if (topAppStr) {
    addRow('twoEnds', { left: isZh ? '主力武器:' : 'Primary Tool:', right: topAppStr, size: 12, gap: 18 });
  }
  if (equivalents) {
    const eqKettles = equivalents.kettles || 0;
    addRow('twoEnds', { left: isZh ? '趣味折算:' : 'Equivalent:', right: isZh ? `烧开 ${eqKettles} 壶水` : `${eqKettles} kettles boiled`, size: 12, gap: 22 });
  }
  addRow('divider', { style: 'dash', gap: 20 });

  // Verdict Stamp
  addRow('center', { text: `【 ${verdict.title} 】`, size: 16, weight: 'bold', fill: '#1c1b18', gap: 22 });
  const wrappedComment = wrapText(verdict.comment, 26);
  for (const line of wrappedComment) {
    addRow('center', { text: `"${line}"`, size: 11, fill: '#555', gap: 16 });
  }
  currentY += 8;

  // Footer
  addRow('divider', { style: 'double', gap: 18 });
  addRow('center', { text: isZh ? '查榜 / 测测你的碳排' : 'Check Board / Test Your Carbon', size: 11, fill: '#777', gap: 16 });
  addRow('center', { text: 'tokencarbon.si', size: 13, weight: 'bold', letterSpacing: '2px', gap: 20 });

  const totalHeight = currentY + 16;

  // Build SVG nodes
  let nodes = '';
  for (const r of rows) {
    const weight = r.weight ? ` font-weight="${r.weight}"` : '';
    const fill = r.fill ? ` fill="${r.fill}"` : ' fill="#1c1b18"';
    const ls = r.letterSpacing ? ` letter-spacing="${r.letterSpacing}"` : '';

    if (r.type === 'center') {
      nodes += `  <text x="${width / 2}" y="${r.y}" font-size="${r.size}" text-anchor="middle"${weight}${fill}${ls}>${escapeXml(r.text)}</text>\n`;
    } else if (r.type === 'twoEnds') {
      nodes += `  <text x="${padding}" y="${r.y}" font-size="${r.size}" text-anchor="start"${weight}${fill}>${escapeXml(r.left)}</text>\n`;
      nodes += `  <text x="${width - padding}" y="${r.y}" font-size="${r.size}" text-anchor="end"${weight}${fill}>${escapeXml(r.right)}</text>\n`;
    } else if (r.type === 'divider') {
      if (r.style === 'double') {
        nodes += `  <line x1="${padding}" y1="${r.y - 3}" x2="${width - padding}" y2="${r.y - 3}" stroke="#b9b4a8" stroke-width="1.5" />\n`;
        nodes += `  <line x1="${padding}" y1="${r.y + 1}" x2="${width - padding}" y2="${r.y + 1}" stroke="#b9b4a8" stroke-width="1.5" />\n`;
      } else {
        nodes += `  <line x1="${padding}" y1="${r.y}" x2="${width - padding}" y2="${r.y}" stroke="#b9b4a8" stroke-width="1" stroke-dasharray="4,3" />\n`;
      }
    }
  }

  // Jagged edges
  const step = 8;
  const count = Math.floor(width / step);
  let topPoints = `0,0`;
  for (let i = 0; i < count; i++) {
    const x1 = i * step + step / 2;
    const x2 = (i + 1) * step;
    topPoints += ` ${x1},5 ${x2},0`;
  }
  let btmPoints = `0,${totalHeight}`;
  for (let i = 0; i < count; i++) {
    const x1 = i * step + step / 2;
    const x2 = (i + 1) * step;
    btmPoints += ` ${x1},${totalHeight - 5} ${x2},${totalHeight}`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalHeight}" width="${width}" height="${totalHeight}">
  <defs>
    <style>
      text { font-family: ui-monospace, "SF Mono", "JetBrains Mono", Consolas, "Courier New", "Noto Sans Mono CJK SC", "Microsoft YaHei", monospace; }
    </style>
  </defs>
  <!-- Paper background -->
  <polygon points="0,0 ${width},0 ${width},${totalHeight} 0,${totalHeight}" fill="#faf9f6" />
  <polygon points="${topPoints} ${width},0 0,0" fill="#e7e3da" />
  <polygon points="${btmPoints} ${width},${totalHeight} 0,${totalHeight}" fill="#e7e3da" />
  <!-- Shadow border line -->
  <rect x="0" y="0" width="${width}" height="${totalHeight}" fill="none" stroke="rgba(0,0,0,0.08)" stroke-width="1" />
${nodes}</svg>`;
}
