/**
 * Geek English Language Dictionary
 * Sharp black humor, terminal aesthetic, no corporate fluff.
 */

export default {
  header: {
    storeName: 'VIBE CODING CARBON FOOTPRINT',
    storeBranch: '',
    orderNo: 'ORDER #',
    dateTime: 'PRINTED AT',
    filterRange: 'PERIOD',
    cashier: 'OPERATOR',
    cashierName: 'You, Only Pressing Enter'
  },
  table: {
    item: 'ITEM',
    qty: 'TOKENS',
    cost: 'ENERGY',
    inputPrompt: 'Input',
    outputCompletion: 'Output',
    cacheRead: 'Cache Hit',
    cacheWrite: 'Cache Write',
    totalTokens: 'TOTAL EFFECTIVE COMPUTE TOKENS'
  },
  physics: {
    sectionTitle: '--- POWER BILL ---',
    itEnergy: 'Bare IT Compute',
    pueEnergy: 'Facility Total Power',
    jouleHeat: 'Joule Heat Exhausted',
    calories: 'Equivalent Heat',
    carbonEmission: 'Carbon Footprint'
  },
  equivalents: {
    sectionTitle: '--- IN OTHER UNITS ---',
    kettles: 'Electric Kettles Boiled (1.5L)',
    kettlesUnit: '(enough instant ramen for weeks)',
    carTrip: 'Gasoline Car Road Trip',
    carTripUnit: '(pure tailpipe emissions)',
    a320Whole: 'Airbus A320 Full Aircraft Thrust',
    a320WholeUnit: '(fuel burn displacement)',
    a320Passenger: 'Airbus A320 Passenger Flight',
    a320PassengerUnit: '(shared across 150 seats)',
    treeAbsorption: 'Mature Hardwood Tree Work',
    treeAbsorptionUnit: '(these trees died for your stack trace)',
    phoneCharges: 'Smartphone Full Charges',
    phoneChargesUnit: '(enough doomscrolling for a lifetime)',
    cacheSaved: 'KV Cache VIP Savings',
    cacheSavedUnit: '(promptly incinerated by your retry button)'
  },
  appBreakdown: {
    sectionTitle: '--- EMISSION CONTRIBUTORS BY TOOL ---',
    codex: 'Codex CLI / IDE',
    claude: 'Claude Code',
    opencode: 'OpenCode',
    antigravity: 'Google Antigravity',
    grok: 'Grok Build',
    other: 'Other Proxy Traffic'
  },
  verdicts: [
    {
      threshold: 100_000,
      title: 'Digital Abstainer',
      comment: 'The electric meter barely blinked. You actually wrote your own code like an ancient artisan.'
    },
    {
      threshold: 1_000_000,
      title: 'Casual Vibe Tourist',
      comment: 'Spinning fans occasionally. You still write for-loops while nervously asking the AI if it is feeling alright.'
    },
    {
      threshold: 10_000_000,
      title: 'Certified Stack-Stitcher',
      comment: 'A power plant burned half a train of coal just to give you async promises that fail 30% of the time.'
    },
    {
      threshold: 50_000_000,
      title: 'Terminal Prompt Addict',
      comment: 'The datacenter cooling towers steam solely for you. Your core skill is typing "fix the error above and don\'t change anything else".'
    },
    {
      threshold: Infinity,
      title: 'Professional Carbon Emitter',
      comment: 'Congrats. Your token count has a comma in it and your server rack has a name. Consider adding \"climate contributor\" to your resume.'
    }
  ],
  footer: {
    disclaimer: '',
    slogan: 'Share this. Your colleagues will love it.',
    webPrompt: 'Run with --web to launch the high-res browser receipt'
  },
  leaderboard: {
    askJoin: '🏆 Join the carbon leaderboard? [Y/n] ',
    disclosure: 'Uploads aggregate numbers under your GitHub identity: all-time + last-30-day token usage, turn counts and active days. No conversation content, file paths or project names. One submission per UTC day; resubmitting overwrites, it does not accumulate.',
    askWeb: '🌐 Open the high-res receipt poster in your browser? [Y/n] ',
    loginWebTitle: 'Sign in with GitHub once to join (no permissions requested, it only proves who you are):',
    loginWebOpened: '  Opened the GitHub authorization page in your browser, please approve.',
    loginWebManual: (url) => `  Open this link in your browser to finish signing in:
  ${url}`,
    loginWebFallback: '  Browser sign-in did not complete, falling back to the device code.',
    loginTitle: 'Sign in with GitHub once to join (no permissions requested, it only proves who you are):',
    loginStep: (uri, code) => `  Open ${uri} in your browser and enter the code: ${code}`,
    loginWaiting: '  Waiting for authorization… (Ctrl+C to cancel)',
    loginDone: (login) => `✅ Signed in as ${login}`,
    loginDenied: '❌ Authorization denied, skipping the leaderboard this time.',
    loginExpired: '❌ The code expired, please run again.',
    loginFailed: (msg) => `❌ Sign-in failed: ${msg}`,
    banned: '🚫 This GitHub account has been blocked from the leaderboard.',
    dryRunTitle: '--dry-run: this is everything that would be uploaded (nothing is sent):',
    submitting: '📡 Submitting…',
    submitted: (login) => `✅ Submitted, ${login}!`,
    rankLine: (all, d30, total) => `   All-time #${all ?? '?'} · Last 30 days #${d30 ?? '?'} · ${total ?? '?'} participants`,
    rankUnknown: (total) => `   ${total ?? '?'} participants so far, see the full board below.`,
    board: (url) => `   Leaderboard: ${url}`,
    alreadyToday: 'ℹ️ Already submitted today. The board accepts one submission per UTC day, come back tomorrow.',
    capacity: '⚠️ Today\'s submission capacity is full, please try again tomorrow.',
    sessionExpired: '⚠️ Your sign-in is no longer valid, run again and re-authorize.',
    failed: (code) => `❌ Submission failed (${code}); your receipt is unaffected.`,
    networkFailed: (msg) => `❌ Cannot reach the leaderboard service: ${msg}`,
    loggedOut: 'Signed out, the local session was deleted.',
    notLoggedIn: 'No local session found.',
    nonInteractive: 'In a non-interactive environment, run token-carbon --submit once interactively to sign in first.'
  }
};
