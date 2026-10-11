/**
 * 极客中文文案字典
 * 遵循 /humanizer-zh 风格：拒绝 AI 翻译腔与中庸说教，保持自嘲、黑色幽默与毒舌。
 */

export default {
  header: {
    storeName: 'VIBE CODING 碳足迹结算',
    storeBranch: '',
    orderNo: '结算单号',
    dateTime: '打印时间',
    filterRange: '统计周期',
    cashier: '操作员',
    cashierName: '只会按 Enter 的你'
  },
  table: {
    item: '项目',
    qty: '用量',
    cost: '能耗折算',
    inputPrompt: '输入',
    outputCompletion: '输出',
    cacheRead: 'Cache 命中',
    cacheWrite: 'Cache 写入',
    totalTokens: '合计有效消耗 Tokens'
  },
  physics: {
    sectionTitle: '--- 电网账单 ---',
    itEnergy: 'IT 芯片纯耗电',
    pueEnergy: '设施总耗电',
    jouleHeat: '释放焦耳热',
    calories: '等效热量消耗',
    carbonEmission: '碳排放当量'
  },
  equivalents: {
    sectionTitle: '--- 换算一下 ---',
    kettles: '烧开 1.5L 电水壶',
    kettlesUnit: '(够全工位吃几箱老坛酸菜泡面)',
    carTrip: '家用燃油车自驾',
    carTripUnit: '(纯正尾气排放距离)',
    a320Whole: '空客 A320 整机推进',
    a320WholeUnit: '(航油燃烧等价位移)',
    a320Passenger: '空客 A320 单客出行',
    a320PassengerUnit: '(150人均摊等价飞行里程)',
    treeAbsorption: '成年阔叶树固碳工时',
    treeAbsorptionUnit: '(这几棵树今年算是白长了)',
    phoneCharges: '手机从零充满电',
    phoneChargesUnit: '(够你通宵刷短视频)',
    cacheSaved: 'KV Cache VIP 羊毛省电',
    cacheSavedUnit: '(省下的电又被重试给倒扣回去了)'
  },
  appBreakdown: {
    sectionTitle: '--- 工具排碳贡献榜 ---',
    codex: 'Codex CLI / IDE',
    claude: 'Claude Code',
    opencode: 'OpenCode',
    antigravity: 'Google Antigravity',
    grok: 'Grok Build',
    other: '其它代理流量'
  },
  verdicts: [
    {
      threshold: 100_000,
      title: '赛博戒断患者',
      comment: '电表甚至懒得为你跳字。你写的代码居然主要靠手敲，建议去挂号检查是否对 AI 脱敏。'
    },
    {
      threshold: 1_000_000,
      title: '轻度 Vibe 观光客',
      comment: '偶尔让服务器转两圈风扇。你还在尝试自己写循环，对机器人的信任度停留在大声问好的阶段。'
    },
    {
      threshold: 10_000_000,
      title: '熟练代码缝合怪',
      comment: '发电厂为你烧了一整车皮煤，换来了一堆跑起来全靠运气的异步脚本与三个拼写错误。'
    },
    {
      threshold: 50_000_000,
      title: '重度 Prompt 依赖晚期',
      comment: '智算中心的冷却塔为你终日蒸腾。你最大的工程能力，是精准在输入框敲下「请修复上面的报错并保持原有逻辑」。'
    },
    {
      threshold: Infinity,
      title: '职业碳排大户',
      comment: '恭喜你，已经用 Token 把冷却水烧开过了。建议下次 commit message 写「为气候变化做贡献」。'
    }
  ],
  footer: {
    disclaimer: '',
    slogan: '截图发出去，你的队友谢谢你',
    webPrompt: '输入 --web 在浏览器中打开高清小票海报'
  },
  leaderboard: {
    askJoin: '🏆 是否加入碳排放排行榜？[Y/n] ',
    disclosure: '将以你的 GitHub 身份上传聚合数字: 全部历史 + 最近 30 天的 token 用量、对话轮数、活跃天数。不含对话内容、文件路径、项目名。每个 UTC 日最多提交一次，重复提交会覆盖而不是累加。',
    askWeb: '🌐 是否在浏览器中打开高清小票海报？[Y/n] ',
    loginWebTitle: '需要用 GitHub 登录一次才能上榜 (不申请任何权限，只用来确认你是谁):',
    loginWebOpened: '  已在浏览器中打开 GitHub 授权页，请点击授权。',
    loginWebManual: (url) => `  请在浏览器中打开这个链接完成授权:
  ${url}`,
    loginWebFallback: '  网页授权没有完成，改用验证码登录。',
    loginTitle: '需要用 GitHub 登录一次才能上榜 (不申请任何权限，只用来确认你是谁):',
    loginStep: (uri, code) => `  请在浏览器打开 ${uri} 并输入验证码: ${code}`,
    loginWaiting: '  等待授权中… (按 Ctrl+C 取消)',
    loginDone: (login) => `✅ 已登录为 ${login}`,
    loginDenied: '❌ 你取消了授权，本次不上榜。',
    loginExpired: '❌ 验证码已过期，请重新运行。',
    loginFailed: (msg) => `❌ 登录失败: ${msg}`,
    banned: '🚫 这个 GitHub 账号已被排行榜屏蔽。',
    dryRunTitle: '--dry-run: 以下是将要上传的全部内容 (不会真正发送):',
    submitting: '📡 正在提交…',
    submitted: (login) => `✅ 提交成功，${login}!`,
    rankLine: (all, d30, total) => `   总榜第 ${all ?? '?'} 名 · 近 30 天第 ${d30 ?? '?'} 名 · 共 ${total ?? '?'} 人上榜`,
    rankUnknown: (total) => `   当前共 ${total ?? '?'} 人上榜，完整榜单见下方链接。`,
    board: (url) => `   排行榜: ${url}`,
    alreadyToday: 'ℹ️ 今天已经提交过了，榜单每个 UTC 日只收一次，明天再来。',
    capacity: '⚠️ 排行榜今日提交已满，请明天再试。',
    sessionExpired: '⚠️ 登录状态已失效，请重新运行并再次授权。',
    failed: (code) => `❌ 提交失败 (${code})，小票不受影响。`,
    networkFailed: (msg) => `❌ 无法连接排行榜服务: ${msg}`,
    loggedOut: '已退出登录，本地会话已删除。',
    notLoggedIn: '当前没有登录会话。',
    nonInteractive: '非交互环境下需要先运行一次 token-carbon --submit 完成登录。'
  }
};
