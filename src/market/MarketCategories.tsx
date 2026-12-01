import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ArrowUpRight, TrendingUp, Layers, Shield, Sparkles } from 'lucide-react'

type MarketCategoriesProps = {
  onStocks: () => void
  onLearn: () => void
  onIpo: () => void
}

type Timeframe = '1D' | '1W' | '1M' | '1Y'

const STOCK_SERIES: Record<Timeframe, {
  delta: string
  positive: boolean
  label: string
  path: string
  points: { x: number; y: number; label: string; value: string }[]
}> = {
  '1D': {
    delta: '+1.07%',
    positive: true,
    label: 'NIFTY 50 · Today',
    path: 'M0 90 C32 84, 52 64, 84 68 S138 78, 168 56 S224 62, 260 40 S318 44, 356 26 S392 22, 420 14',
    points: [
      { x: 84, y: 68, label: '10:30', value: '25,412' },
      { x: 168, y: 56, label: '12:15', value: '25,488' },
      { x: 260, y: 40, label: '14:00', value: '25,546' },
      { x: 356, y: 26, label: '15:15', value: '25,590' },
      { x: 416, y: 14, label: 'Close', value: '25,607' },
    ],
  },
  '1W': {
    delta: '+2.48%',
    positive: true,
    label: 'NIFTY 50 · 1 Week',
    path: 'M0 95 C38 92, 64 76, 98 72 S152 48, 190 54 S248 64, 286 38 S342 28, 380 22 S406 16, 420 10',
    points: [
      { x: 98, y: 72, label: 'Mon', value: '25,120' },
      { x: 190, y: 54, label: 'Tue', value: '25,295' },
      { x: 286, y: 38, label: 'Thu', value: '25,440' },
      { x: 380, y: 22, label: 'Fri', value: '25,570' },
      { x: 416, y: 10, label: 'Now', value: '25,607' },
    ],
  },
  '1M': {
    delta: '+4.92%',
    positive: true,
    label: 'NIFTY 50 · 1 Month',
    path: 'M0 98 C40 88, 72 86, 108 66 S162 74, 204 52 S258 34, 298 42 S352 24, 388 18 S408 12, 420 8',
    points: [
      { x: 108, y: 66, label: 'Wk 1', value: '24,680' },
      { x: 204, y: 52, label: 'Wk 2', value: '24,990' },
      { x: 298, y: 42, label: 'Wk 3', value: '25,210' },
      { x: 388, y: 18, label: 'Wk 4', value: '25,540' },
      { x: 416, y: 8, label: 'Now', value: '25,607' },
    ],
  },
  '1Y': {
    delta: '+18.4%',
    positive: true,
    label: 'NIFTY 50 · 1 Year',
    path: 'M0 102 C36 96, 68 82, 104 78 S158 64, 198 58 S252 68, 294 40 S348 26, 386 16 S408 10, 420 6',
    points: [
      { x: 104, y: 78, label: 'Q1', value: '22,150' },
      { x: 198, y: 58, label: 'Q2', value: '23,480' },
      { x: 294, y: 40, label: 'Q3', value: '24,620' },
      { x: 386, y: 16, label: 'Q4', value: '25,380' },
      { x: 416, y: 6, label: 'Now', value: '25,607' },
    ],
  },
}

const STOCK_MOVERS = [
  { symbol: 'HDFCBANK', price: '₹1,742', delta: '+1.84%', positive: true },
  { symbol: 'RELIANCE', price: '₹1,298', delta: '+0.92%', positive: true },
  { symbol: 'INFY', price: '₹1,864', delta: '-0.38%', positive: false },
]

const ETF_BASKETS = [
  {
    code: 'NIFTYBEES',
    title: 'Nifty 50 Index',
    ter: '0.04% TER',
    ret: '+16.8% 3Y',
    weights: [
      { label: 'Financials', pct: 34, tone: '#111' },
      { label: 'IT & Tech', pct: 14, tone: '#526274' },
      { label: 'Energy', pct: 12, tone: '#1677e8' },
      { label: 'Others', pct: 40, tone: '#d1d9e2' },
    ],
  },
  {
    code: 'GOLDBEES',
    title: '24K Gold Bullion',
    ter: '0.79% TER',
    ret: '+21.4% 3Y',
    weights: [
      { label: 'Physical Gold', pct: 96, tone: '#d97706' },
      { label: 'Cash', pct: 4, tone: '#d1d9e2' },
    ],
  },
  {
    code: 'BANKBEES',
    title: 'Nifty Bank Index',
    ter: '0.19% TER',
    ret: '+14.2% 3Y',
    weights: [
      { label: 'Private Banks', pct: 74, tone: '#111' },
      { label: 'PSU Banks', pct: 26, tone: '#1677e8' },
    ],
  },
]

const BOND_TENORS = [
  { tenor: '1Y G-Sec', yield: '6.85%', coupon: 'Quarterly', risk: 'Sovereign' },
  { tenor: '5Y G-Sec', yield: '7.12%', coupon: 'Semi-annual', risk: 'Sovereign' },
  { tenor: '10Y SDL', yield: '7.34%', coupon: 'Semi-annual', risk: 'AAA Rated' },
]

const IPO_ISSUES = [
  {
    name: 'NTPC Green Energy',
    band: '₹102 – ₹108',
    status: 'Open',
    sub: '2.4x',
    progress: 78,
    lot: '1 Lot · 138 sh',
  },
  {
    name: 'Swiggy Ltd',
    band: '₹371 – ₹390',
    status: 'Open',
    sub: '3.6x',
    progress: 92,
    lot: '1 Lot · 38 sh',
  },
  {
    name: 'Vishal Mega Mart',
    band: '₹74 – ₹78',
    status: 'Upcoming',
    sub: 'Opens Thu',
    progress: 28,
    lot: '1 Lot · 190 sh',
  },
]

function handleCardKeyDown(event: KeyboardEvent<HTMLElement>, action: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    action()
  }
}

export default function MarketCategories({ onStocks, onLearn, onIpo }: MarketCategoriesProps) {
  const [timeframe, setTimeframe] = useState<Timeframe>('1D')
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null)
  const [activeEtfIdx, setActiveEtfIdx] = useState(0)
  const [activeBondIdx, setActiveBondIdx] = useState(1)
  const [activeIpoIdx, setActiveIpoIdx] = useState(0)

  const stockSeries = STOCK_SERIES[timeframe]
  const activePoint = hoveredPoint !== null ? stockSeries.points[hoveredPoint] : stockSeries.points[stockSeries.points.length - 1]
  const activeEtf = ETF_BASKETS[activeEtfIdx]
  const activeBond = BOND_TENORS[activeBondIdx]

  return (
    <section className="market-categories-section" aria-labelledby="market-categories-title">
      <div className="market-categories-heading">
        <span className="section-kicker">EXPLORE THE MARKET</span>
        <h2 id="market-categories-title">India's stock market at your words</h2>
        <p>Explore stocks, discover investing guides, and see what TradeFlow is building next.</p>
      </div>
      <div className="market-category-grid">
        <div className="market-category-column">
          {/* ── STOCKS CARD ── */}
          <article
            className="market-category-card market-category-stocks"
            role="button"
            tabIndex={0}
            onClick={onStocks}
            onKeyDown={e => handleCardKeyDown(e, onStocks)}
          >
            <div className="mc-card-head">
              <div className="mc-title-group">
                <span className="mc-icon"><TrendingUp size={15} /></span>
                <div>
                  <h3>Stocks</h3>
                  <p>NSE &amp; BSE equities with live momentum</p>
                </div>
              </div>
              <div className="mc-tf-tabs" role="group" aria-label="Timeframe">
                {(['1D', '1W', '1M', '1Y'] as Timeframe[]).map(tf => (
                  <button
                    key={tf}
                    type="button"
                    className={timeframe === tf ? 'active' : ''}
                    onClick={e => {
                      e.stopPropagation()
                      setTimeframe(tf)
                      setHoveredPoint(null)
                    }}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            <div className="mc-stock-readout">
              <div>
                <span className="mc-readout-label">{stockSeries.label} · {activePoint.label}</span>
                <strong className="mc-readout-val">{activePoint.value}</strong>
              </div>
              <span className={`mc-pill ${stockSeries.positive ? 'up' : 'down'}`}>{stockSeries.delta}</span>
            </div>

            <div className="market-category-chart" onMouseLeave={() => setHoveredPoint(null)}>
              <svg viewBox="0 0 420 112" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="stock-chart-fill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#1677e8" stopOpacity=".18" />
                    <stop offset="100%" stopColor="#1677e8" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <line x1="0" y1="28" x2="420" y2="28" stroke="#eef2f6" strokeWidth="1" />
                <line x1="0" y1="58" x2="420" y2="58" stroke="#eef2f6" strokeWidth="1" />
                <line x1="0" y1="88" x2="420" y2="88" stroke="#eef2f6" strokeWidth="1" />
                <path d={`${stockSeries.path} V112 H0 Z`} fill="url(#stock-chart-fill)" />
                <path d={stockSeries.path} fill="none" stroke="#1677e8" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                {stockSeries.points.map((pt, idx) => {
                  const isActive = (hoveredPoint === null && idx === stockSeries.points.length - 1) || hoveredPoint === idx
                  return (
                    <g key={pt.label}>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isActive ? 4.5 : 3}
                        fill={isActive ? '#1677e8' : '#fff'}
                        stroke="#1677e8"
                        strokeWidth="2"
                      />
                      <rect
                        x={pt.x - 28}
                        y={0}
                        width={56}
                        height={112}
                        fill="transparent"
                        onMouseEnter={() => setHoveredPoint(idx)}
                      />
                    </g>
                  )
                })}
              </svg>
            </div>

            <div className="mc-movers-strip">
              {STOCK_MOVERS.map(m => (
                <div className="mc-mover-chip" key={m.symbol}>
                  <b>{m.symbol}</b>
                  <span>{m.price}</span>
                  <em className={m.positive ? 'up' : 'down'}>{m.delta}</em>
                </div>
              ))}
            </div>

            <div className="mc-card-foot">
              <span className="mc-foot-meta">2,400+ listed companies</span>
              <span className="market-category-link">Explore stocks <ArrowUpRight size={14} /></span>
            </div>
          </article>

          {/* ── BONDS CARD ── */}
          <article
            className="market-category-card market-category-bonds"
            role="button"
            tabIndex={0}
            onClick={onLearn}
            onKeyDown={e => handleCardKeyDown(e, onLearn)}
          >
            <div className="mc-card-head">
              <div className="mc-title-group">
                <span className="mc-icon"><Shield size={15} /></span>
                <div>
                  <h3>Bonds</h3>
                  <p>Yields, coupons, and sovereign fixed income</p>
                </div>
              </div>
              <span className="mc-badge-neutral">{activeBond.risk}</span>
            </div>

            <div className="mc-bond-ladder" role="group" aria-label="Bond maturities">
              {BOND_TENORS.map((b, idx) => (
                <button
                  key={b.tenor}
                  type="button"
                  className={`mc-bond-pill${activeBondIdx === idx ? ' active' : ''}`}
                  onClick={e => {
                    e.stopPropagation()
                    setActiveBondIdx(idx)
                  }}
                >
                  <span>{b.tenor}</span>
                  <strong>{b.yield}</strong>
                </button>
              ))}
            </div>

            <div className="mc-card-foot">
              <span className="mc-foot-meta">Coupon: {activeBond.coupon}</span>
              <span className="market-category-link">Explore the guide <ArrowUpRight size={14} /></span>
            </div>
          </article>
        </div>

        <div className="market-category-column">
          {/* ── ETFs CARD ── */}
          <article
            className="market-category-card market-category-etfs"
            role="button"
            tabIndex={0}
            onClick={onLearn}
            onKeyDown={e => handleCardKeyDown(e, onLearn)}
          >
            <div className="mc-card-head">
              <div className="mc-title-group">
                <span className="mc-icon"><Layers size={15} /></span>
                <div>
                  <h3>ETFs</h3>
                  <p>Low-cost index &amp; commodity baskets</p>
                </div>
              </div>
              <span className="mc-pill up">{activeEtf.ret}</span>
            </div>

            <div className="mc-etf-tabs" role="group" aria-label="ETF baskets">
              {ETF_BASKETS.map((etf, idx) => (
                <button
                  key={etf.code}
                  type="button"
                  className={`mc-etf-tab${activeEtfIdx === idx ? ' active' : ''}`}
                  onClick={e => {
                    e.stopPropagation()
                    setActiveEtfIdx(idx)
                  }}
                >
                  {etf.code}
                </button>
              ))}
            </div>

            <div className="mc-etf-alloc" aria-label="Basket allocation">
              <div className="mc-alloc-bar">
                {activeEtf.weights.map(w => (
                  <span key={w.label} style={{ width: `${w.pct}%`, background: w.tone }} title={`${w.label}: ${w.pct}%`} />
                ))}
              </div>
              <div className="mc-alloc-legend">
                {activeEtf.weights.map(w => (
                  <span key={w.label}>
                    <i style={{ background: w.tone }} />
                    {w.label} {w.pct}%
                  </span>
                ))}
              </div>
            </div>

            <div className="mc-card-foot">
              <span className="mc-foot-meta">{activeEtf.title} · {activeEtf.ter}</span>
              <span className="market-category-link">Explore ETFs <ArrowUpRight size={14} /></span>
            </div>
          </article>

          {/* ── IPOs CARD ── */}
          <article
            className="market-category-card market-category-ipos"
            role="button"
            tabIndex={0}
            onClick={onIpo}
            onKeyDown={e => handleCardKeyDown(e, onIpo)}
          >
            <div className="mc-card-head">
              <div className="mc-title-group">
                <span className="mc-icon"><Sparkles size={15} /></span>
                <div>
                  <h3>IPOs</h3>
                  <p>Live mainboard subscriptions &amp; issue bands</p>
                </div>
              </div>
              <span className="mc-live-pill"><i /> 2 Open</span>
            </div>

            <div className="mc-ipo-list">
              {IPO_ISSUES.map((ipo, idx) => {
                const selected = activeIpoIdx === idx
                return (
                  <button
                    key={ipo.name}
                    type="button"
                    className={`mc-ipo-row${selected ? ' active' : ''}`}
                    onClick={e => {
                      e.stopPropagation()
                      setActiveIpoIdx(idx)
                    }}
                  >
                    <div className="mc-ipo-top">
                      <div>
                        <strong>{ipo.name}</strong>
                        <small>{ipo.band} · {ipo.lot}</small>
                      </div>
                      <span className={`mc-ipo-status ${ipo.status === 'Open' ? 'open' : 'upcoming'}`}>
                        {ipo.status === 'Open' ? `${ipo.sub} Sub` : ipo.sub}
                      </span>
                    </div>
                    <div className="mc-ipo-meter">
                      <span style={{ width: `${ipo.progress}%` }} />
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="mc-card-foot">
              <span className="mc-foot-meta">ASBA &amp; UPI ready</span>
              <span className="market-category-link">View IPO board <ArrowUpRight size={14} /></span>
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}
