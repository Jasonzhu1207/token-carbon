/**
 * English copy
 * Receipt voice: short lines, dry humor, no slogans, no emoji.
 */

export default {
  header: {
    storeName: 'VIBE CODING CARBON FOOTPRINT',
    storeBranch: '',
    orderNo: 'ORDER #',
    dateTime: 'PRINTED',
    filterRange: 'PERIOD',
    cashier: 'CASHIER',
    cashierName: 'your Enter key'
  },
  table: {
    item: 'ITEM',
    qty: 'TOKENS',
    cost: 'ENERGY',
    inputPrompt: 'Input',
    outputCompletion: 'Output',
    cacheRead: 'Cache read',
    cacheWrite: 'Cache write',
    totalTokens: 'TOTAL'
  },
  physics: {
    sectionTitle: '--- POWER BILL ---',
    itEnergy: 'IT load',
    pueEnergy: 'Facility total (incl. cooling)',
    jouleHeat: 'Waste heat',
    calories: 'In food calories',
    carbonEmission: 'Carbon'
  },
  equivalents: {
    sectionTitle: '--- IN OTHER UNITS ---',
    kettles: 'Water boiled (1.5 L)',
    carTrip: 'Driving a gas car',
    a320Whole: 'Flying a whole A320',
    a320Passenger: 'One seat on an A320',
    treeAbsorption: 'One tree soaking it up',
    phoneCharges: 'Phone charged 0-100%',
    cacheSaved: 'Saved by the cache',
    units: { kettles: 'kettles', treeYears: 'years', charges: 'times' }
  },
  appBreakdown: {
    sectionTitle: '--- BY TOOL ---',
    codex: 'Codex CLI / IDE',
    claude: 'Claude Code',
    opencode: 'OpenCode',
    antigravity: 'Google Antigravity',
    grok: 'Grok Build',
    dsh: 'DeepSeek Harness',
    devin: 'Devin',
    other: 'Other',
    turns: (n) => `${n} turns`,
    empty: 'No supported local usage found',
    emptyHint: 'Try --all for full history. Reads Codex, Claude Code, OpenCode, Antigravity, Grok Build, DSH, Devin (not Cursor/Copilot).',
    emptyHintAll: 'Reads local logs from Codex, Claude Code, OpenCode, Antigravity, Grok Build, DSH, and Devin (not Cursor/Copilot).'
  },
  verdicts: [
    {
      threshold: 100_000,
      title: 'Mostly Handwritten',
      comment: 'The meter barely moved. You may actually be writing your own code.'
    },
    {
      threshold: 1_000_000,
      title: 'Casual Prompter',
      comment: 'The fans spun up once or twice. You still write your own for-loops; the AI just names the variables.'
    },
    {
      threshold: 10_000_000,
      title: 'Half Autopilot',
      comment: 'Somewhere a power plant burned a little extra coal, and you got a build that works. Nobody knows why.'
    },
    {
      threshold: 50_000_000,
      title: 'Fully Hooked',
      comment: 'Some of the cooling-tower steam is yours. Your most-used prompt: "still broken, try again".'
    },
    {
      threshold: Infinity,
      title: 'Heavy Emitter',
      comment: 'The cooling tower knows you by name. Does the project run? Unclear. The meter certainly does.'
    }
  ],
  footer: {
    disclaimer: '',
    slogan: 'Thanks for burning with us',
    webPrompt: 'Add --web to see the poster version in a browser'
  },
  web: {
    save: 'Save PNG',
    svg: 'Download SVG',
    copy: 'Copy text',
    copyImg: 'Copy image',
    copied: 'Copied',
    copyFailed: 'Copy failed, try Save PNG',
    switchLang: '中文',
    note: 'A rough estimate from public research. Could be off by 10x.',
    started: (url) => `Poster ready at ${url}`,
    stop: 'Ctrl+C to quit'
  },
  cli: {
    exported: (p) => `Saved to ${p}`,
    failed: (msg) => `Something went wrong: ${msg}`
  },
  leaderboard: {
    askJoin: 'Join the leaderboard? [Y/n] ',
    disclosure: 'Joining uploads a few totals under your GitHub account: token counts, turns and active days, for 2026 and for the last 30 days, plus token and turn counts per tool (Codex, Claude Code, etc.). No conversations, paths or project names. One submission per UTC day; a later one replaces it instead of adding up.',
    askWeb: 'Open the poster in a browser? [Y/n] ',
    loginWebTitle: 'First submission needs a GitHub sign-in. No permissions requested; it only checks who you are.',
    loginWebOpened: '  Browser is open. Click Authorize.',
    loginWebManual: (url) => `  Couldn't open a browser. Open this link:
  ${url}`,
    loginWebFallback: '  Browser sign-in didn\'t go through. Switching to a device code.',
    loginTitle: 'First submission needs a GitHub sign-in. No permissions requested; it only checks who you are.',
    loginStep: (uri, code) => `  Open ${uri} and enter ${code}`,
    loginWaiting: '  Waiting for you… (Ctrl+C to cancel)',
    loginDone: (login) => `Signed in as ${login}`,
    loginDenied: 'You cancelled, so no leaderboard this time.',
    loginExpired: 'Timed out. Run it again.',
    loginFailed: (msg) => `Sign-in failed: ${msg}`,
    banned: 'This GitHub account is not allowed on the board.',
    dryRunTitle: '--dry-run: this is everything that would be uploaded. Nothing is sent.',
    submitting: 'Submitting…',
    submitted: (login) => `You're on the board, ${login}.`,
    rankLine: (all, d30, total, beat) => `  2026 #${all ?? '?'}${beat !== null && beat !== undefined ? ` (beats ${beat}%)` : ''} · Last 30 days #${d30 ?? '?'} · ${total ?? '?'} people`,
    rankUnknown: (total) => `  ${total ?? '?'} people on the board. Check the site for your rank.`,
    board: (url) => `  Board: ${url}`,
    alreadyToday: 'Already submitted today. Come back after midnight UTC.',
    capacity: 'Too many submissions today. Try again after midnight UTC.',
    sessionExpired: 'Your sign-in expired. Run it again to sign back in.',
    failed: (code) => `Submit failed (${code}). Your receipt is fine.`,
    networkFailed: (msg) => `Could not reach the board: ${msg}`,
    loggedOut: 'Signed out. Local session deleted.',
    notLoggedIn: 'You weren\'t signed in.',
    nonInteractive: 'Can\'t sign in from here. Run token-carbon --submit once in a regular terminal first.'
  }
};
