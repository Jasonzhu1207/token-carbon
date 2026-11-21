/**
 * 中文文案
 * 小票口吻: 短句, 冷幽默点到为止, 不喊口号, 不堆 emoji。
 */

export default {
  header: {
    storeName: 'VIBE CODING 碳足迹结算',
    storeBranch: '',
    orderNo: '单号',
    dateTime: '打印时间',
    filterRange: '统计区间',
    cashier: '收银员',
    cashierName: '你的回车键'
  },
  table: {
    item: '项目',
    qty: '用量',
    cost: '耗电',
    inputPrompt: '输入',
    outputCompletion: '输出',
    cacheRead: '缓存命中',
    cacheWrite: '缓存写入',
    totalTokens: '合计'
  },
  physics: {
    sectionTitle: '--- 电费单 ---',
    itEnergy: 'IT 设备耗电',
    pueEnergy: '机房总耗电 (含制冷)',
    jouleHeat: '最后都变成了热',
    calories: '折合食物热量',
    carbonEmission: '碳排放'
  },
  equivalents: {
    sectionTitle: '--- 换算一下 ---',
    kettles: '烧开 1.5L 的水',
    carTrip: '燃油车开',
    a320Whole: '一整架 A320 飞',
    a320Passenger: '一个人坐 A320 飞',
    treeAbsorption: '一棵树吸回来要',
    phoneCharges: '手机从 0 充到满',
    cacheSaved: '缓存帮你省下',
    units: { kettles: '壶', treeYears: '年', charges: '次' }
  },
  appBreakdown: {
    sectionTitle: '--- 按工具 ---',
    codex: 'Codex CLI / IDE',
    claude: 'Claude Code',
    opencode: 'OpenCode',
    antigravity: 'Google Antigravity',
    grok: 'Grok Build',
    dsh: 'DeepSeek Harness',
    devin: 'Devin',
    other: '其他',
    turns: (n) => `${n} 轮`,
    empty: '当前区间内未检测到本地用量',
    emptyHint: '可试试 --all 查看全部历史；支持 Codex / Claude Code / OpenCode / Antigravity / Grok Build / DSH / Devin（暂不支持 Cursor / Copilot 等）。',
    emptyHintAll: '仅读取 Codex / Claude Code / OpenCode / Antigravity / Grok Build / DSH / Devin 的本地日志（暂不支持 Cursor / Copilot 等）。'
  },
  verdicts: [
    {
      threshold: 100_000,
      title: '基本手写',
      comment: '电表基本没动。看来代码真是你自己写的。'
    },
    {
      threshold: 1_000_000,
      title: '偶尔问问',
      comment: '风扇转了几圈。for 循环还是你自己写的，AI 只负责起变量名。'
    },
    {
      threshold: 10_000_000,
      title: '半自动驾驶',
      comment: '电厂多添了几铲煤，换来一个能跑的版本。为什么能跑，别问。'
    },
    {
      threshold: 50_000_000,
      title: '重度依赖',
      comment: '机房多开了一台空调，算你的。你写得最多的一行代码是「还是不对，再看看」。'
    },
    {
      threshold: Infinity,
      title: '排放大户',
      comment: '冷却塔都认识你了。项目能不能跑不知道，电表倒是一直在跑。'
    }
  ],
  footer: {
    disclaimer: '',
    slogan: '谢谢惠顾，下次少烧点',
    webPrompt: '加 --web 可以在浏览器里看海报版'
  },
  web: {
    save: '存为 PNG',
    svg: '下载 SVG',
    copy: '复制文本',
    copyImg: '复制图片',
    copied: '已复制',
    copyFailed: '复制失败，试试存为 PNG',
    switchLang: 'English',
    note: '按公开研究粗略估算，差一个数量级也正常',
    started: (url) => `海报在这里: ${url}`,
    stop: 'Ctrl+C 退出'
  },
  cli: {
    exported: (p) => `已导出: ${p}`,
    failed: (msg) => `出错了: ${msg}`
  },
  leaderboard: {
    askJoin: '上排行榜吗？[Y/n] ',
    disclosure: '上榜会用你的 GitHub 账号上传几个总数：2026 年度和最近 30 天的 token 数、对话轮数、活跃天数，外加每个工具 (Codex、Claude Code 之类) 各自的 token 数和轮数。对话内容、路径、项目名都不传。每天 (UTC) 能交一次，之后再交会覆盖旧的，不累加。',
    askWeb: '在浏览器里看海报？[Y/n] ',
    loginWebTitle: '第一次上榜要用 GitHub 登录。不申请任何权限，只确认你是谁。',
    loginWebOpened: '  浏览器已经打开，点 Authorize 就行。',
    loginWebManual: (url) => `  浏览器没能自动打开，手动访问:
  ${url}`,
    loginWebFallback: '  网页登录没走通，换成验证码登录。',
    loginTitle: '第一次上榜要用 GitHub 登录。不申请任何权限，只确认你是谁。',
    loginStep: (uri, code) => `  打开 ${uri}，输入 ${code}`,
    loginWaiting: '  等你授权… (Ctrl+C 取消)',
    loginDone: (login) => `已登录: ${login}`,
    loginDenied: '你取消了授权，这次不上榜。',
    loginExpired: '超时了，重新跑一次就行。',
    loginFailed: (msg) => `登录没成功: ${msg}`,
    banned: '这个 GitHub 账号上不了榜。',
    dryRunTitle: '--dry-run: 下面就是会上传的全部内容，这次不发送。',
    submitting: '提交中…',
    submitted: (login) => `${login} 已上榜。`,
    rankLine: (all, d30, total, beat) => `  2026 年度第 ${all ?? '?'} 名${beat !== null && beat !== undefined ? ` (击败了 ${beat}% 的用户)` : ''} · 近 30 天第 ${d30 ?? '?'} 名 · 共 ${total ?? '?'} 人`,
    rankUnknown: (total) => `  榜上现在 ${total ?? '?'} 人，你的名次去网页上看。`,
    board: (url) => `  榜单: ${url}`,
    alreadyToday: '今天交过了，明天 (UTC) 再来。',
    capacity: '今天的提交名额满了，明天 (UTC) 再试。',
    sessionExpired: '登录失效了，再运行一次重新登录。',
    failed: (code) => `提交失败 (${code})，小票不受影响。`,
    networkFailed: (msg) => `连不上排行榜: ${msg}`,
    loggedOut: '已退出，本地会话删掉了。',
    notLoggedIn: '本来就没登录。',
    nonInteractive: '这里没法登录。先在普通终端里跑一次 token-carbon --submit。'
  }
};
