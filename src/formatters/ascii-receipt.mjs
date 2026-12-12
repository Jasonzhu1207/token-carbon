/**
 * 终端高保真等宽 Unicode 热敏小票格式化器
 * 精准处理 CJK 全角字符宽度 (2字符) 与 ANSI 颜色代码，确保排版严格对齐不漂移。
 */

import { CONSTANTS } from '../engine/physics.mjs';

export function formatLocalDateTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// 计算字符串在终端中的视觉列宽 (CJK字符计为 2，半角字符计为 1，忽略 ANSI 色彩序列)
export function visualWidth(str) {
  if (!str) return 0;
  // 移除 ANSI 颜色代码
  const stripped = str.replace(/\x1b\[[0-9;]*m/g, '');
  let width = 0;
  for (let i = 0; i < stripped.length; i++) {
    const code = stripped.charCodeAt(i);
    // 判断是否为中文字符、全角符号、Emoji 常用范围
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0xff00 && code <= 0xffef) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0x20000 && code <= 0x2a6df) ||
      (code >= 0x1f300 && code <= 0x1f9ff)
    ) {
      width += 2;
    } else {
      width += 1;
    }
  }
  return width;
}

// 按视觉宽度折行: 中文逐字断, 英文按单词断
export function wrapText(text, maxWidth, widthOf = visualWidth) {
  const tokens = text.match(/[!-~]+|\s+|[^\s]/gu) || [];
  const out = [];
  let line = '';
  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) {
      if (line) line += ' ';
      continue;
    }
    if (line && widthOf(line + tok) > maxWidth) {
      out.push(line.trimEnd());
      line = tok;
    } else {
      line += tok;
    }
  }
  if (line.trim()) out.push(line.trimEnd());
  return out;
}

// 终端字符居中填充
export function padCenter(str, targetWidth, fillChar = ' ') {
  const current = visualWidth(str);
  if (current >= targetWidth) return str;
  const left = Math.floor((targetWidth - current) / 2);
  const right = targetWidth - current - left;
  return fillChar.repeat(left) + str + fillChar.repeat(right);
}

// 终端左右两端对齐排版
export function padTwoEnds(leftStr, rightStr, targetWidth, fillChar = ' ') {
  const lWidth = visualWidth(leftStr);
  const rWidth = visualWidth(rightStr);
  const spaces = Math.max(1, targetWidth - lWidth - rWidth);
  return leftStr + fillChar.repeat(spaces) + rightStr;
}

// 终端三列对齐排版 (左、中、右)
export function padThreeCols(col1, col2, col3, w1, w2, w3) {
  const c1 = col1 + ' '.repeat(Math.max(0, w1 - visualWidth(col1)));
  const c2PadLeft = Math.max(0, w2 - visualWidth(col2));
  const c2 = ' '.repeat(c2PadLeft) + col2;
  const c3PadLeft = Math.max(0, w3 - visualWidth(col3));
  const c3 = ' '.repeat(c3PadLeft) + col3;
  return c1 + ' ' + c2 + ' ' + c3;
}

// 店标: 六边形框 + 右下角挂一张小票。只用 ASCII, 中文 Windows 终端会把框线/方块字符算成双宽, 一用就错位。
// LOGO_RED 与 LOGO 逐字对应, r 的位置打红色
const LOGO = [
  String.raw`  _.-'-._       `,
  String.raw`/#'-._.-'#\     `,
  String.raw`|#|     |#|     `,
  String.raw`|#|     |#|____ `,
  String.raw`\#'-._.-'#|::::|`,
  String.raw`  '-._.-' |/\/\|`,
];
const LOGO_RED = [
  '......rrr.......',
  '.........rr.....',
  '................',
  '...........rrrr.',
  'rr........rrrrrr',
  '..rrr.....rrrrrr',
];

function colorLogoRow(row, mask, red, reset) {
  if (!red) return row;
  return row.replace(/./g, (ch, i) => {
    const on = mask[i] === 'r';
    const prevOn = i > 0 && mask[i - 1] === 'r';
    return (on && !prevOn ? red : '') + ch + (on && mask[i + 1] !== 'r' ? reset : '');
  });
}

/**
 * 格式化输出终端字符小票
 * @param {Object} data - 整合数据 (registry, physics, equivalents, i18n)
 * @param {Object} [options={}]
 * @param {boolean} [options.noColor=false]
 * @returns {string} 终端打印字符串
 */
export function renderAsciiReceipt(data, options = {}) {
  const { registry, physics, equivalents, i18n } = data;
  const { t, lang } = i18n;
  const W = 54; // 小票标准宽度

  const lines = [];

  // ANSI 样式
  const reset = options.noColor ? '' : '\x1b[0m';
  const bold = options.noColor ? '' : '\x1b[1m';
  const dim = options.noColor ? '' : '\x1b[2m';
  const green = options.noColor ? '' : '\x1b[32m';
  const yellow = options.noColor ? '' : '\x1b[33m';
  const cyan = options.noColor ? '' : '\x1b[36m';
  const red = options.noColor ? '' : '\x1b[31m';

  // 撕纸波浪边
  lines.push(`${dim}.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.${reset}`);
  lines.push('');

  // 店标
  const pad = ' '.repeat(Math.floor((W - LOGO[0].length) / 2));
  for (let i = 0; i < LOGO.length; i++) {
    lines.push((pad + colorLogoRow(LOGO[i], LOGO_RED[i], red, reset)).trimEnd());
  }
  lines.push('');

  // 抬头
  lines.push(bold + padCenter(t.header.storeName, W) + reset);
  lines.push(padCenter('======================================================', W));
  lines.push('');

  // 基础元信息
  const nowStr = formatLocalDateTime();
  const orderId = `VC-${Math.abs(physics.tokens.total).toString(16).toUpperCase().padStart(8, '0')}`;
  const periodLabel = lang === 'zh' ? registry.timeFilter.labelZh : registry.timeFilter.label;

  lines.push(padTwoEnds(`${t.header.orderNo}:`, orderId, W));
  lines.push(padTwoEnds(`${t.header.filterRange}:`, periodLabel, W));
  lines.push(padTwoEnds(`${t.header.dateTime}:`, nowStr, W));
  lines.push(padTwoEnds(`${t.header.cashier}:`, t.header.cashierName, W));
  lines.push(dim + '-'.repeat(W) + reset);

  // Token 明细表格 (三列)
  // 左列: 项目 (26) | 中列: Token 用量 (14) | 右列: 芯片耗电 (10)
  lines.push(bold + padThreeCols(t.table.item, t.table.qty, t.table.cost, 26, 14, 11) + reset);
  lines.push(dim + '-'.repeat(W) + reset);

  const fmtTok = (n) => n.toLocaleString();
  const fmtWh = (wh) => (wh < 1000 ? `${wh.toFixed(1)} Wh` : `${(wh / 1000).toFixed(2)} kWh`);

  const inWh = (physics.tokens.uncachedInput * CONSTANTS.K_IN_WH_PER_1K) / 1000;
  const outWh = (physics.tokens.output * CONSTANTS.K_OUT_WH_PER_1K) / 1000;
  const cReadWh = (physics.tokens.cacheRead * CONSTANTS.K_CACHE_READ_WH_PER_1K) / 1000;
  const cWriteWh = (physics.tokens.cacheWrite * CONSTANTS.K_CACHE_WRITE_WH_PER_1K) / 1000;

  lines.push(padThreeCols(t.table.inputPrompt, fmtTok(physics.tokens.uncachedInput), fmtWh(inWh), 26, 14, 11));
  lines.push(padThreeCols(t.table.outputCompletion, fmtTok(physics.tokens.output), fmtWh(outWh), 26, 14, 11));
  if (physics.tokens.cacheRead > 0) {
    lines.push(padThreeCols(t.table.cacheRead, fmtTok(physics.tokens.cacheRead), fmtWh(cReadWh), 26, 14, 11));
  }
  if (physics.tokens.cacheWrite > 0) {
    lines.push(padThreeCols(t.table.cacheWrite, fmtTok(physics.tokens.cacheWrite), fmtWh(cWriteWh), 26, 14, 11));
  }

  lines.push(dim + '-'.repeat(W) + reset);
  lines.push(bold + padTwoEnds(t.table.totalTokens, fmtTok(physics.tokens.total) + ' TOKENS', W) + reset);
  lines.push('');

  // 物理与碳排放账单
  lines.push(bold + cyan + padCenter(t.physics.sectionTitle, W) + reset);
  lines.push(padTwoEnds(t.physics.itEnergy, `${physics.energy.itKwh.toFixed(3)} kWh`, W));
  lines.push(bold + padTwoEnds(t.physics.pueEnergy, `${physics.energy.facilityKwh.toFixed(3)} kWh`, W) + reset);
  lines.push(padTwoEnds(t.physics.jouleHeat, `${physics.energy.megaJoules.toFixed(2)} MJ`, W));
  lines.push(padTwoEnds(t.physics.calories, `${physics.energy.kcal.toFixed(1)} kcal`, W));
  lines.push(bold + red + padTwoEnds(t.physics.carbonEmission, `${physics.carbon.kg.toFixed(3)} kg CO2e`, W) + reset);
  lines.push('');

  // 换算一下
  lines.push(bold + yellow + padCenter(t.equivalents.sectionTitle, W) + reset);
  lines.push(padTwoEnds(`· ${t.equivalents.kettles}:`, `${equivalents.kettles.formatted} ${t.equivalents.units.kettles}`, W));

  lines.push(padTwoEnds(`· ${t.equivalents.carTrip}:`, `${equivalents.carKm.formatted} km`, W));

  lines.push(padTwoEnds(`· ${t.equivalents.a320Whole}:`, equivalents.a320.formattedWhole, W));

  lines.push(padTwoEnds(`· ${t.equivalents.a320Passenger}:`, equivalents.a320.formattedPassenger, W));

  lines.push(padTwoEnds(`· ${t.equivalents.treeAbsorption}:`, `${equivalents.trees.formattedYears} ${t.equivalents.units.treeYears}`, W));

  lines.push(padTwoEnds(`· ${t.equivalents.phoneCharges}:`, `${equivalents.phoneCharges.formatted} ${t.equivalents.units.charges}`, W));

  if (equivalents.savings.kwh > 0) {
    lines.push(green + padTwoEnds(`· ${t.equivalents.cacheSaved}:`, `${equivalents.savings.formattedKwh} kWh`, W) + reset);
  }
  lines.push('');

  // 工具排碳贡献
  lines.push(bold + padCenter(t.appBreakdown.sectionTitle, W) + reset);
  let shownApps = 0;
  for (const [appKey, stat] of Object.entries(registry.byApp)) {
    if (stat.total > 0) {
      shownApps++;
      const appName = t.appBreakdown[appKey] || appKey;
      const share = ((stat.total / Math.max(1, physics.tokens.total)) * 100).toFixed(1);
      lines.push(padTwoEnds(`${appName} (${t.appBreakdown.turns(stat.turns)})`, `${fmtTok(stat.total)} (${share}%)`, W));
    }
  }
  if (shownApps === 0) {
    lines.push(dim + padCenter(t.appBreakdown.empty, W) + reset);
    const hint = registry.timeFilter?.isAll ? t.appBreakdown.emptyHintAll : t.appBreakdown.emptyHint;
    if (hint) {
      for (const l of wrapText(hint, W - 4)) lines.push(dim + '  ' + l + reset);
    }
  }
  lines.push('');

  // 评语 (按 token 总量分档)
  const totalTok = physics.tokens.total;
  let chosenVerdict = t.verdicts[t.verdicts.length - 1];
  for (const v of t.verdicts) {
    if (totalTok < v.threshold) {
      chosenVerdict = v;
      break;
    }
  }

  lines.push(padCenter('------------------------------------------------------', W));
  if (totalTok) {
    for (const l of wrapText(chosenVerdict.comment, W - 4)) lines.push('  ' + l);
  } else {
    lines.push(padCenter(t.appBreakdown.noVerdict, W));
  }
  lines.push(padCenter('------------------------------------------------------', W));
  lines.push('');

  // 条形码
  lines.push(dim + padCenter('||| | | |||||| | ||| |||| | ||||| ||| | |||| |', W) + reset);
  lines.push(dim + padCenter(orderId, W) + reset);
  lines.push('');

  // 底部自嘲
  if (t.footer.disclaimer) {
    lines.push(bold + padCenter(t.footer.disclaimer, W) + reset);
  }
  lines.push(dim + padCenter(t.footer.slogan, W) + reset);
  lines.push('');
  lines.push(`${dim}·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.${reset}`);

  return lines.join('\n');
}
