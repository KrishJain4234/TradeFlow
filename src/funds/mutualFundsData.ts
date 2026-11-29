export type MutualFund = {
  slug: string
  name: string
  amc: string
  category: string
  plan: string
  nav: number
  navDate: string
  dayChangePct: number
  returns1Y: number
  returns3Y: number
  returns5Y: number
  expenseRatio: number
  aumCr: number
  minSip: number
  minLumpsum: number
  exitLoad: string
  riskLevel: 'Very High' | 'High' | 'Moderately High' | 'Moderate'
  benchmark: string
  fundManager: string
  rating: number
  summary: string
  topHoldings: { name: string; sector: string; weight: number }[]
  sectorAllocation: { sector: string; weight: number }[]
}

export const MUTUAL_FUNDS: MutualFund[] = [
  {
    slug: 'hdfc-flexi-cap',
    name: 'HDFC Flexi Cap Fund',
    amc: 'HDFC Mutual Fund',
    category: 'Equity · Flexi Cap',
    plan: 'Direct Plan · Growth',
    nav: 1942.8,
    navDate: '28 Nov 2026',
    dayChangePct: 0.64,
    returns1Y: 24.6,
    returns3Y: 22.4,
    returns5Y: 24.9,
    expenseRatio: 0.74,
    aumCr: 64520,
    minSip: 100,
    minLumpsum: 100,
    exitLoad: '1% if redeemed within 1 year',
    riskLevel: 'Very High',
    benchmark: 'NIFTY 500 TRI',
    fundManager: 'Roshi Jain',
    rating: 5,
    summary:
      'An open-ended dynamic equity scheme investing across large-cap, mid-cap, and small-cap stocks with a focus on quality businesses at reasonable valuations.',
    topHoldings: [
      { name: 'HDFC Bank Ltd.', sector: 'Financial Services', weight: 9.2 },
      { name: 'ICICI Bank Ltd.', sector: 'Financial Services', weight: 8.4 },
      { name: 'Axis Bank Ltd.', sector: 'Financial Services', weight: 6.8 },
      { name: 'NTPC Ltd.', sector: 'Utilities & Energy', weight: 5.1 },
      { name: 'Infosys Ltd.', sector: 'Information Technology', weight: 4.9 },
      { name: 'State Bank of India', sector: 'Financial Services', weight: 4.6 },
    ],
    sectorAllocation: [
      { sector: 'Financial Services', weight: 36.4 },
      { sector: 'Information Technology', weight: 12.8 },
      { sector: 'Healthcare', weight: 10.5 },
      { sector: 'Energy & Utilities', weight: 9.7 },
      { sector: 'Capital Goods', weight: 8.9 },
      { sector: 'Others', weight: 21.7 },
    ],
  },
  {
    slug: 'parag-parikh-flexi-cap',
    name: 'Parag Parikh Flexi Cap Fund',
    amc: 'PPFAS Mutual Fund',
    category: 'Equity · Flexi Cap',
    plan: 'Direct Plan · Growth',
    nav: 86.45,
    navDate: '28 Nov 2026',
    dayChangePct: 0.42,
    returns1Y: 23.1,
    returns3Y: 19.8,
    returns5Y: 23.6,
    expenseRatio: 0.63,
    aumCr: 82410,
    minSip: 1000,
    minLumpsum: 1000,
    exitLoad: '2% within 365 days; 1% between 366–730 days',
    riskLevel: 'Very High',
    benchmark: 'NIFTY 500 TRI',
    fundManager: 'Rajeev Thakkar',
    rating: 5,
    summary:
      'Value-oriented flexi-cap fund combining Indian blue-chip equities with selective global technology leaders for long-term compounding.',
    topHoldings: [
      { name: 'HDFC Bank Ltd.', sector: 'Financial Services', weight: 8.1 },
      { name: 'Bajaj Holdings & Inv.', sector: 'Financial Services', weight: 6.9 },
      { name: 'Coal India Ltd.', sector: 'Energy', weight: 5.8 },
      { name: 'Power Grid Corp.', sector: 'Utilities', weight: 5.5 },
      { name: 'Alphabet Inc.', sector: 'Global Tech', weight: 4.8 },
    ],
    sectorAllocation: [
      { sector: 'Financial Services', weight: 28.5 },
      { sector: 'Information Technology', weight: 16.2 },
      { sector: 'Energy & Utilities', weight: 14.4 },
      { sector: 'Consumer Discretionary', weight: 11.2 },
      { sector: 'Others', weight: 29.7 },
    ],
  },
  {
    slug: 'sbi-small-cap',
    name: 'SBI Small Cap Fund',
    amc: 'SBI Mutual Fund',
    category: 'Equity · Small Cap',
    plan: 'Direct Plan · Growth',
    nav: 196.15,
    navDate: '28 Nov 2026',
    dayChangePct: 0.91,
    returns1Y: 27.4,
    returns3Y: 21.9,
    returns5Y: 26.8,
    expenseRatio: 0.69,
    aumCr: 32890,
    minSip: 500,
    minLumpsum: 5000,
    exitLoad: '1% if redeemed within 1 year',
    riskLevel: 'Very High',
    benchmark: 'BSE 250 SmallCap TRI',
    fundManager: 'R. Srinivasan',
    rating: 4,
    summary:
      'Seeks long-term capital growth by investing predominantly in high-conviction small-cap companies across consumer, industrial, and specialty chemical themes.',
    topHoldings: [
      { name: 'Blue Star Ltd.', sector: 'Consumer Durables', weight: 4.1 },
      { name: 'SBFC Finance Ltd.', sector: 'Financial Services', weight: 3.7 },
      { name: 'Kalpataru Projects', sector: 'Infrastructure', weight: 3.5 },
      { name: 'Finolex Industries', sector: 'Industrials', weight: 3.2 },
    ],
    sectorAllocation: [
      { sector: 'Industrials & Capital Goods', weight: 24.6 },
      { sector: 'Consumer Discretionary', weight: 19.3 },
      { sector: 'Financial Services', weight: 15.8 },
      { sector: 'Chemicals', weight: 11.4 },
      { sector: 'Others', weight: 28.9 },
    ],
  },
  {
    slug: 'icici-bluechip',
    name: 'ICICI Prudential Bluechip Fund',
    amc: 'ICICI Prudential MF',
    category: 'Equity · Large Cap',
    plan: 'Direct Plan · Growth',
    nav: 112.34,
    navDate: '28 Nov 2026',
    dayChangePct: 0.38,
    returns1Y: 21.2,
    returns3Y: 18.7,
    returns5Y: 19.9,
    expenseRatio: 0.86,
    aumCr: 61740,
    minSip: 100,
    minLumpsum: 100,
    exitLoad: '1% if redeemed within 1 year',
    riskLevel: 'Very High',
    benchmark: 'NIFTY 100 TRI',
    fundManager: 'Anish Tawakley',
    rating: 5,
    summary:
      'Large-cap core equity fund investing in established market leaders with strong balance sheets and earnings visibility.',
    topHoldings: [
      { name: 'ICICI Bank Ltd.', sector: 'Financial Services', weight: 9.4 },
      { name: 'Reliance Industries Ltd.', sector: 'Energy & Telecom', weight: 8.2 },
      { name: 'Larsen & Toubro Ltd.', sector: 'Infrastructure', weight: 6.5 },
      { name: 'Infosys Ltd.', sector: 'Information Technology', weight: 5.9 },
    ],
    sectorAllocation: [
      { sector: 'Financial Services', weight: 32.1 },
      { sector: 'Information Technology', weight: 13.7 },
      { sector: 'Energy & Oil', weight: 11.8 },
      { sector: 'Automobiles', weight: 9.4 },
      { sector: 'Others', weight: 33.0 },
    ],
  },
  {
    slug: 'hdfc-mid-cap',
    name: 'HDFC Mid-Cap Opportunities Fund',
    amc: 'HDFC Mutual Fund',
    category: 'Equity · Mid Cap',
    plan: 'Direct Plan · Growth',
    nav: 204.56,
    navDate: '28 Nov 2026',
    dayChangePct: 0.78,
    returns1Y: 29.8,
    returns3Y: 26.5,
    returns5Y: 27.4,
    expenseRatio: 0.76,
    aumCr: 74900,
    minSip: 100,
    minLumpsum: 100,
    exitLoad: '1% if redeemed within 1 year',
    riskLevel: 'Very High',
    benchmark: 'NIFTY Midcap 150 TRI',
    fundManager: 'Chirag Setalvad',
    rating: 5,
    summary:
      'Flagship mid-cap fund targeting scalable emerging leaders with sustainable competitive advantages and healthy return on equity.',
    topHoldings: [
      { name: 'Max Healthcare Institute', sector: 'Healthcare', weight: 4.3 },
      { name: 'Indian Hotels Co. Ltd.', sector: 'Hospitality', weight: 3.9 },
      { name: 'Coforge Ltd.', sector: 'Information Technology', weight: 3.6 },
      { name: 'Federal Bank Ltd.', sector: 'Financial Services', weight: 3.4 },
    ],
    sectorAllocation: [
      { sector: 'Financial Services', weight: 22.4 },
      { sector: 'Industrials', weight: 18.6 },
      { sector: 'Healthcare', weight: 14.9 },
      { sector: 'Information Technology', weight: 11.2 },
      { sector: 'Others', weight: 32.9 },
    ],
  },
  {
    slug: 'nippon-small-cap',
    name: 'Nippon India Small Cap Fund',
    amc: 'Nippon India MF',
    category: 'Equity · Small Cap',
    plan: 'Direct Plan · Growth',
    nav: 188.9,
    navDate: '28 Nov 2026',
    dayChangePct: 1.05,
    returns1Y: 28.9,
    returns3Y: 25.4,
    returns5Y: 30.2,
    expenseRatio: 0.68,
    aumCr: 58300,
    minSip: 100,
    minLumpsum: 5000,
    exitLoad: '1% if redeemed within 1 year',
    riskLevel: 'Very High',
    benchmark: 'NIFTY Smallcap 250 TRI',
    fundManager: 'Samir Rachh',
    rating: 5,
    summary:
      'Broadly diversified small-cap portfolio spreading risk across 180+ emerging businesses in manufacturing, financials, and engineering.',
    topHoldings: [
      { name: 'MCX India Ltd.', sector: 'Financial Services', weight: 2.9 },
      { name: 'Tube Investments of India', sector: 'Auto & Engineering', weight: 2.6 },
      { name: 'HDFC Bank Ltd.', sector: 'Financial Services', weight: 2.3 },
      { name: 'Apar Industries Ltd.', sector: 'Capital Goods', weight: 2.1 },
    ],
    sectorAllocation: [
      { sector: 'Capital Goods', weight: 21.5 },
      { sector: 'Financial Services', weight: 16.4 },
      { sector: 'Chemicals & Materials', weight: 13.8 },
      { sector: 'Consumer Goods', weight: 12.1 },
      { sector: 'Others', weight: 36.2 },
    ],
  },
]
