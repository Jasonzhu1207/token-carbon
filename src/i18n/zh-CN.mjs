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
    cashierName: '键盘前发呆的你'
  },
  table: {
    item: '项目',
    qty: '用量',
    cost: '能耗折算',
    inputPrompt: '输入 Prompt (Prefill 矩阵计算)',
    outputCompletion: '输出 Completion (逐字自回归)',
    cacheRead: 'KV Cache 命中读取 (羊毛折扣)',
    cacheWrite: 'KV Cache 写入创建',
    totalTokens: '合计有效消耗 Tokens'
  },
  physics: {
    sectionTitle: '--- 电网账单 ---',
    itEnergy: 'IT 芯片纯耗电',
    pueEnergy: '设施总耗电 (含散热 PUE 1.2)',
    jouleHeat: '释放焦耳热 (热力学第一定律)',
    calories: '等效热量消耗',
    carbonEmission: '碳排放当量 (混合电网 410g/kWh)'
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
    slogan: '感谢光临赛博炼铁厂 · 请随手保存并嘲笑队友',
    webPrompt: '输入 --web 在浏览器中打开高清小票海报'
  }
};
