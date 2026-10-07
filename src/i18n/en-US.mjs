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
    cashierName: 'You, Staring at the Cursor'
  },
  table: {
    item: 'ITEM',
    qty: 'TOKENS',
    cost: 'ENERGY',
    inputPrompt: 'Input Prompt (Prefill Matrix Math)',
    outputCompletion: 'Output Completion (Autoregressive)',
    cacheRead: 'KV Cache Read Hit (VIP Discount)',
    cacheWrite: 'KV Cache Write / Eviction',
    totalTokens: 'TOTAL EFFECTIVE COMPUTE TOKENS'
  },
  physics: {
    sectionTitle: '--- POWER BILL ---',
    itEnergy: 'Bare IT Compute Energy',
    pueEnergy: 'Facility Total Power (PUE 1.2)',
    jouleHeat: 'Joule Heat Exhausted (1st Law)',
    calories: 'Equivalent Heat (Food Calories)',
    carbonEmission: 'Carbon Footprint (Grid 410g/kWh)'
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
    slogan: 'THANK YOU FOR VIBING WITH US · PLEASE RECYCLE THIS THERMAL PAPER',
    webPrompt: 'Run with --web to launch the high-res browser receipt'
  }
};
