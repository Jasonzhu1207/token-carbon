import { wrapText, visualWidth, formatLocalDateTime } from './ascii-receipt.mjs';

import { calculatePhysics, CONSTANTS } from '../engine/physics.mjs';
import { calculateEquivalents } from '../engine/equivalents.mjs';

/** A same-day retry can refer to an older upload, even from a different machine. */
export function rankingData(data) {
  const sub = data.submission || data.rankInfo;
  if (!sub) return data;
  const board = data.board === '30d' ? 'd30' : 'all';
  if (Number.isFinite(sub.tokens?.[board]) && Number.isFinite(sub.kwh?.[board])) {
    const kwh = sub.kwh[board];
    const grams = kwh * CONSTANTS.CARBON_INTENSITY_G_PER_KWH;
    const physics = {
      tokens: { total: sub.tokens[board] }, energy: { facilityKwh: kwh },
      carbon: { grams, kg: grams / 1000 }, savings: { kwh: 0, carbonKg: 0 }
    };
    const byApp = Object.fromEntries(Object.entries(sub.agents?.[board] || {}).map(([key, v]) =>
      [key, { total: v[0] ?? v.tokens, turns: v[1] ?? v.turns }]));
    const registry = { byApp, stats: { totalTurns: sub.turns?.[board] } };
    return { ...data, physics, registry, equivalents: calculateEquivalents(physics) };
  }
  const registry = data.windows?.annual;
  if (!registry) return data;
  const physics = calculatePhysics(registry.tokens);
  return { ...data, registry, physics, equivalents: calculateEquivalents(physics) };
}

function escapeXml(unsafe) {
  if (unsafe === undefined || unsafe === null) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtTokens(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
}

/**
 * 将战报评语格式化为 1~2 行并包裹唯一引号，优先在自然句读断句，避免难看的孤字换行
 * @param {string} comment
 * @param {number} maxWidth
 * @returns {string[]}
 */
export function wrapReceiptComment(comment, maxWidth = 60) {
  const full = `"${comment}"`;
  if (visualWidth(full) <= maxWidth) {
    return [full];
  }

  // 优先在句号、感叹号、问号处做自然换行与宽度均衡
  const sentences = comment.split(/(?<=[。！？!?])/g).filter(Boolean);
  if (sentences.length >= 2) {
    let bestSplit = -1;
    let bestDiff = Infinity;
    for (let i = 1; i < sentences.length; i++) {
      const part1 = sentences.slice(0, i).join('').trim();
      const part2 = sentences.slice(i).join('').trim();
      const w1 = visualWidth(`"${part1}`);
      const w2 = visualWidth(`${part2}"`);
      if (w1 <= maxWidth && w2 <= maxWidth) {
        const diff = Math.abs(w1 - w2);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestSplit = i;
        }
      }
    }
    if (bestSplit !== -1) {
      const p1 = sentences.slice(0, bestSplit).join('').trim();
      const p2 = sentences.slice(bestSplit).join('').trim();
      return [`"${p1}`, `${p2}"`];
    }
  }

  // 降级为通用按词换行，确保只在首尾加引号
  const lines = wrapText(comment, maxWidth - 4);
  if (lines.length === 0) return [full];
  if (lines.length === 1) return [`"${lines[0]}"`];
  lines[0] = `"${lines[0]}`;
  lines[lines.length - 1] = `${lines[lines.length - 1]}"`;
  return lines;
}

/**
 * 矢量 SVG 上榜排名战报小票生成器 (与 tokencarbon.si 保持一致设计)
 * @param {Object} data - 包含 physics, equivalents, i18n, submission 或 rankInfo, login
 * @returns {string} SVG 文本
 */
export function renderRankingSvgReceipt(data) {
  const { physics, equivalents, i18n, registry } = rankingData(data);
  const lang = i18n?.lang || 'zh';
  const isZh = lang === 'zh';

  const sub = data.submission || data.rankInfo || {};
  const season = Number(sub.season || data.windows?.season) || new Date().getUTCFullYear();
  const rank = sub.rank || {};
  const beat = sub.beat || {};
  const login = sub.login || (sub.session && sub.session.login) || (data.session && data.session.login) || null;
  const recent = data.board === '30d';
  const board = recent ? 'd30' : 'all';
  const total = sub.totals?.[board] ?? (recent ? null : sub.totalUsers);
  const totalUsers = Number.isFinite(total) && total > 0 ? total : null;
  const position = rank[board] ?? (recent ? sub.rank30d : sub.rankAll) ?? null;
  const rank30d = recent ? null : (rank.d30 ?? sub.rank30d ?? null);
  const isSubmitted = Boolean(position || sub.ok || totalUsers);
  const beatVal = beat[board] ?? (recent ? null : sub.beatVal) ?? null;
  const standingTitle = recent
    ? (isZh ? '[ 提交前 30 天排位 ]' : '[ 30 DAYS AT SUBMISSION ]')
    : (isZh ? `[ ${season} 年度总排位 ]` : `[ ${season} ANNUAL STANDING ]`);

  // Verdict
  const totalTokens = physics?.tokens?.total || 0;
  const verdicts = i18n?.t?.verdicts || [];
  const verdict = totalTokens === 0 ? { title: i18n.t.appBreakdown.noVerdict, comment: i18n.t.appBreakdown.empty } : verdicts.find((v) => totalTokens < v.threshold) || verdicts[verdicts.length - 1] || { title: '赛博炼丹师', comment: 'AI 编程碳排实至名归。' };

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

  const width = 420;
  const padding = 24;
  const rows = [];
  let currentY = 38;

  function addRow(type, payload) {
    rows.push({ type, y: currentY, ...payload });
    currentY += (payload.gap || 20);
  }

  // Header
  const titleText = 'VIBE CODING CARBON BOARD';
  const subTitle = isSubmitted
    ? (isZh ? '- 上榜战报 -' : '- RANKING RECEIPT -')
    : (isZh ? '- 本地战报预览 -' : '- LOCAL SUMMARY CARD -');
  addRow('center', { text: titleText, size: 15, weight: 'bold', fill: '#1c1b18', gap: 18 });
  addRow('center', { text: subTitle, size: 11, fill: '#77736a', gap: 14 });
  addRow('divider', { style: 'dash', gap: 24 });

  // Metadata
  const nowStr = (isSubmitted && sub.submittedDay) || formatLocalDateTime().slice(0, 10);
  const coderDisplay = login ? `@${login}` : (isZh ? '本地开发者' : 'Local Coder');
  addRow('twoEnds', { left: 'CODER:', right: coderDisplay, size: 12, leftFill: '#77736a', rightFill: '#1c1b18', rightWeight: 'bold', gap: 20 });
  addRow('twoEnds', { left: 'DATE:', right: nowStr, size: 11, leftFill: '#77736a', rightFill: '#77736a', gap: 12 });
  addRow('divider', { style: 'dash', gap: 26 });

  // Big Rank Block
  if (position) {
    addRow('center', { text: standingTitle, size: 12, weight: 'bold', fill: '#0284c7', gap: 44 });
    addRow('center', { text: `NO. ${String(position).padStart(2, '0')}`, size: 40, weight: '900', fill: '#c8321e', gap: 26 });
    if (beatVal !== null) {
      addRow('center', { text: isZh ? `>>> 超过本榜 ${beatVal}% 的参与者 <<<` : `>>> Ahead of ${beatVal}% on this board <<<`, size: 13, weight: 'bold', fill: '#16a34a', gap: 20 });
    }
    const subStandingText = rank30d && totalUsers
      ? (isZh ? `( 提交前 30 天第 ${rank30d} 名 · 年度共 ${totalUsers} 人 )` : `( 30 days at submission #${rank30d} · annual n=${totalUsers} )`)
      : totalUsers
        ? (isZh ? `( 榜上共 ${totalUsers} 人 )` : `( Participants: ${totalUsers} )`)
        : '';
    if (subStandingText) {
      addRow('center', { text: subStandingText, size: 11, fill: '#77736a', gap: 16 });
    }
  } else if (isSubmitted) {
    addRow('center', { text: standingTitle, size: 12, weight: 'bold', fill: '#0284c7', gap: 38 });
    addRow('center', { text: isZh ? '已上榜' : 'LISTED', size: 30, weight: '900', fill: '#c8321e', gap: 24 });
    addRow('center', { text: isZh ? '数据已收录于碳排放榜' : 'Your stats are on the board', size: 12, weight: 'bold', fill: '#16a34a', gap: 18 });
    if (totalUsers) {
      addRow('center', { text: isZh ? `( 榜上共 ${totalUsers} 人 · 大榜显示前 100 位 )` : `( ${totalUsers} people on board · Top 100 shown )`, size: 11, fill: '#77736a', gap: 16 });
    }
  } else {
    const localPeriod = isZh
      ? (registry?.timeFilter?.labelZh || `${season} 年度`)
      : (registry?.timeFilter?.label || `Year ${season}`);
    addRow('center', { text: isZh ? `[ ${localPeriod}本地战报 ]` : `[ ${localPeriod.toUpperCase()} LOCAL SUMMARY ]`, size: 12, weight: 'bold', fill: '#0284c7', gap: 38 });
    addRow('center', { text: isZh ? '尚未上榜' : 'UNRANKED', size: 28, weight: '900', fill: '#77736a', gap: 24 });
    addRow('center', { text: !totalTokens ? i18n.t.appBreakdown.noVerdict : isZh ? '运行 npx token-carbon@latest --submit 上榜' : 'Rank with npx token-carbon@latest --submit', size: 11, fill: '#77736a', gap: 18 });
  }
  addRow('divider', { style: 'dash', gap: 22 });

  // Carbon Stats
  addRow('center', { text: isZh ? '--- 核心排碳战绩 ---' : '--- CARBON RECORD ---', size: 12, weight: 'bold', fill: '#77736a', gap: 26 });
  const kwh = physics?.energy?.facilityKwh || 0;
  const kgCo2 = physics?.carbon?.kg || 0;

  addRow('twoEnds', {
    left: isZh ? '总消耗量:' : 'Total Energy:',
    right: `${kwh.toFixed(2)} kWh (${fmtTokens(totalTokens)} TOK)`,
    size: 12,
    leftFill: '#1c1b18',
    rightFill: '#1c1b18',
    rightWeight: 'bold',
    gap: 22
  });
  addRow('twoEnds', {
    left: isZh ? '碳排放量:' : 'Carbon Emission:',
    right: `${kgCo2.toFixed(2)} kg CO2e`,
    size: 12,
    leftFill: '#1c1b18',
    rightFill: '#c8321e',
    rightWeight: 'bold',
    gap: 22
  });

  const turns = registry?.stats?.totalTurns ?? sub.turns?.[board] ?? sub.turnsAll ?? null;
  if (turns) {
    addRow('twoEnds', {
      left: isZh ? '对话总轮数:' : 'Total Turns:',
      right: isZh ? `${Number(turns).toLocaleString()} 轮` : `${Number(turns).toLocaleString()} turns`,
      size: 12,
      leftFill: '#1c1b18',
      rightFill: '#1c1b18',
      gap: 22
    });
  }

  if (topAppStr) {
    addRow('twoEnds', {
      left: isZh ? '常用工具:' : 'Primary Tool:',
      right: topAppStr,
      size: 12,
      leftFill: '#1c1b18',
      rightFill: '#1c1b18',
      gap: 22
    });
  }

  if (equivalents) {
    const eqKettles = equivalents.kettles?.formatted ?? (typeof equivalents.kettles === 'number' ? String(equivalents.kettles) : (equivalents.kettles?.value != null ? String(equivalents.kettles.value) : '0'));
    addRow('twoEnds', {
      left: isZh ? '趣味折算:' : 'Equivalent:',
      right: isZh ? `烧开 ${eqKettles} 壶水` : `${eqKettles} kettles boiled`,
      size: 12,
      leftFill: '#1c1b18',
      rightFill: '#1c1b18',
      gap: 22
    });
  }
  addRow('divider', { style: 'dash', gap: 32 });

  // Verdict Stamp
  addRow('center', { text: `【 ${verdict.title} 】`, size: 16, weight: 'bold', fill: '#1c1b18', gap: 20 });
  const commentLines = wrapReceiptComment(verdict.comment, isZh ? 60 : 54);
  for (let i = 0; i < commentLines.length; i++) {
    const isLast = i === commentLines.length - 1;
    addRow('center', { text: commentLines[i], size: 11, fill: '#555', gap: isLast ? 22 : 16 });
  }

  // Footer
  addRow('divider', { style: 'solid', gap: 26 });
  addRow('center', { text: isZh ? '用电与碳排为粗略估算' : 'Estimated energy and emissions', size: 11, fill: '#635f57', gap: 18 });
  addRow('center', { text: 'tokencarbon.si', size: 12, weight: 'bold', letterSpacing: '2px', fill: '#1c1b18', gap: 20 });

  const totalHeight = currentY + 12;

  // Build SVG nodes
  let nodes = '';
  for (const r of rows) {
    const weight = r.weight ? ` font-weight="${r.weight}"` : '';
    const fill = r.fill ? ` fill="${r.fill}"` : ' fill="#1c1b18"';
    const ls = r.letterSpacing ? ` letter-spacing="${r.letterSpacing}"` : '';

    if (r.type === 'center') {
      nodes += `  <text x="${width / 2}" y="${r.y}" font-size="${r.size}" text-anchor="middle"${weight}${fill}${ls}>${escapeXml(r.text)}</text>\n`;
    } else if (r.type === 'twoEnds') {
      const leftWeight = r.leftWeight ? ` font-weight="${r.leftWeight}"` : weight;
      const leftFill = r.leftFill ? ` fill="${r.leftFill}"` : fill;
      const rightWeight = r.rightWeight ? ` font-weight="${r.rightWeight}"` : weight;
      const rightFill = r.rightFill ? ` fill="${r.rightFill}"` : fill;
      nodes += `  <text x="${padding}" y="${r.y}" font-size="${r.size}" text-anchor="start"${leftWeight}${leftFill}>${escapeXml(r.left)}</text>\n`;
      nodes += `  <text x="${width - padding}" y="${r.y}" font-size="${r.size}" text-anchor="end"${rightWeight}${rightFill}>${escapeXml(r.right)}</text>\n`;
    } else if (r.type === 'divider') {
      if (r.style === 'solid') {
        nodes += `  <line x1="20" y1="${r.y}" x2="${width - 20}" y2="${r.y}" stroke="#b9b4a8" stroke-width="1.5" />\n`;
      } else if (r.style === 'double') {
        nodes += `  <line x1="20" y1="${r.y - 2}" x2="${width - 20}" y2="${r.y - 2}" stroke="#b9b4a8" stroke-width="1.5" />\n`;
        nodes += `  <line x1="20" y1="${r.y + 2}" x2="${width - 20}" y2="${r.y + 2}" stroke="#b9b4a8" stroke-width="1.5" />\n`;
      } else {
        nodes += `  <line x1="20" y1="${r.y}" x2="${width - 20}" y2="${r.y}" stroke="#b9b4a8" stroke-dasharray="4,3" />\n`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalHeight}" width="${width}" height="${totalHeight}">
  <defs>
    <style>
      text { font-family: ui-monospace, "SF Mono", Consolas, monospace; }
    </style>
  </defs>
  <rect width="${width}" height="${totalHeight}" fill="#faf9f6" stroke="#b9b4a8" stroke-width="1.5" />
${nodes}</svg>`;
}
