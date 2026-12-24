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
    noVerdict: '用量待确认',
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
    disclaimer: '用电与碳排为粗略估算 · tokencarbon.si',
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
    note: '按固定系数粗略估算，实际用电取决于模型、硬件和机房。',
    started: (url) => `海报在这里: ${url}`,
    stop: 'Ctrl+C 退出'
  },
  cli: {
    exported: (p) => `已导出: ${p}`,
    failed: (msg) => `出错了: ${msg}`
  },
  leaderboard: {
    askJoin: defaultJoin => defaultJoin
      ? '公开上榜？按回车提交，输入 n 跳过 [Y/n] '
      : '公开上榜？输入 y 提交年度汇总，按回车跳过 [y/N] ',
    disclosure: year => `可选公开榜单 · ${year} 年度及提交前 30 天（年内），与当前小票的筛选区间无关。\n公开 GitHub 用户名、ID、token 总数、估算用电和碳排、轮数、活跃天数及提交日期。\n上传分项 token 和分工具用量汇总，不传对话、路径、项目名或模型名。\n每天限交一次（UTC），保留至覆盖或撤榜。会话最长一年。在 tokencarbon.si 登录可撤榜。`,
    empty: '本年度没有可提交的用量。小票仍可保存。',
    wrongSeason: '榜单已跨年，请确认系统时间并使用最新版重新统计。',
    askWeb: '在浏览器里看海报？[Y/n] ',
    loginWebTitle: '第一次上榜要用 GitHub 登录。只验证 GitHub 身份，不申请仓库权限。',
    loginWebOpened: '  浏览器已经打开，点 Authorize 就行。',
    loginWebManual: (url) => `  浏览器没能自动打开，手动访问:
  ${url}`,
    loginWebFallback: '  网页登录没走通，换成验证码登录。',
    loginTitle: '第一次上榜要用 GitHub 登录。只验证 GitHub 身份，不申请仓库权限。',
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
    rankLine: (year, rank, d30, total, beat) => `  ${year} 年度第 ${rank} 名${beat != null ? `（超过本榜 ${beat}% 的参与者）` : ''}${d30 ? ` · 提交前 30 天第 ${d30} 名` : ''} · 年度共 ${total} 人`,
    rankUnknown: total => `  已参加年度榜，共 ${total} 人。大榜仅展示前 100 位的名次。`,
    board: (url) => `  榜单: ${url}`,
    limited: '请求过于频繁，请稍等一分钟再试。',
    missingSaved: '没有读到可用的战报。若已撤榜，请等到下个 UTC 日再提交。',
    alreadyToday: '今天已提交，读取已有战报。下个 UTC 日可更新。',
    capacity: '今天的提交名额满了，明天 (UTC) 再试。',
    sessionExpired: '登录失效了，再运行一次重新登录。',
    failed: (code) => `提交失败 (${code})，小票不受影响。`,
    networkFailed: (msg) => `连不上排行榜: ${msg}`,
    loggedOut: '已退出，本地会话删掉了。',
    notLoggedIn: '本来就没登录。',
    nonInteractive: '这里没法登录。先在普通终端里跑一次 token-carbon --submit。'
  }
};
