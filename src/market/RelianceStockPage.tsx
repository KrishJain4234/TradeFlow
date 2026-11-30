import { useState, useEffect, useRef } from 'react'
import './reliance-stock.css'
import {
  ArrowLeft, TrendingUp, TrendingDown, BarChart2, Info,
  Zap, Building2, Globe, ShoppingBag, Wifi, ChevronUp, ChevronDown,
} from 'lucide-react'

// ─── Static demo data ────────────────────────────────────────────────────────
const COMPANY = {
  name: 'Reliance Industries Ltd',
  symbol: 'RELIANCE',
  exchange: 'NSE',
  sector: 'Diversified Conglomerate',
  isin: 'INE002A01018',
  marketCap: '19.4L Cr',
  pe: 24.6,
  eps: 101.4,
  high52: 3217.9,
  low52: 2220.3,
  dividendYield: '0.37%',
  bookValue: 1372,
  debtToEquity: 0.28,
  roe: 8.4,
}

const SEGMENTS = [
  { icon: Wifi,       label: 'Jio Platforms',  color: '#1677e8', pct: 38 },
  { icon: ShoppingBag, label: 'Retail',         color: '#18c875', pct: 29 },
  { icon: Zap,        label: 'O2C (Energy)',    color: '#f49b3c', pct: 24 },
  { icon: Globe,      label: 'Media & Others',  color: '#a766e6', pct: 9  },
]

const NEWS = [
  { title: 'Jio Platforms crosses 500M subscribers, beats analyst forecasts', age: '2h ago', tag: 'Earnings' },
  { title: 'Reliance Retail eyes global expansion; MoU signed with Dubai-based group', age: '1d ago', tag: 'Strategy' },
  { title: 'RIL Q3 results: Net profit up 11% YoY on strong Jio and Retail growth', age: '3d ago', tag: 'Results' },
  { title: "Mukesh Ambani's Green Energy play: 10 GW solar capacity on track", age: '5d ago', tag: 'ESG' },
]

// Deterministic sparkline heights (% of bar area), 30 data-points
const SPARK = [
  40, 44, 42, 48, 50, 47, 55, 53, 58, 60,
  57, 62, 64, 61, 68, 70, 65, 72, 75, 71,
  78, 76, 80, 83, 79, 85, 82, 87, 90, 88,
]

const BASE_PRICE = 2491.35

// ─── Types ───────────────────────────────────────────────────────────────────
interface Props {
  onBack: () => void
  onVoiceBuy?: () => void
}

// ─── Component ───────────────────────────────────────────────────────────────
export default function RelianceStockPage({ onBack, onVoiceBuy }: Props) {
  const [price, setPrice] = useState(BASE_PRICE)
  const [change, setChange] = useState(+34.75)
  const [changePct, setChangePct] = useState(+1.41)
  const [tab, setTab] = useState<'overview' | 'financials' | 'news'>('overview')
  const [hoveredBar, setHoveredBar] = useState<number | null>(null)
  const [orderQty, setOrderQty] = useState(5)
  const [orderPlaced, setOrderPlaced] = useState(false)
  const [orderMsg, setOrderMsg] = useState('')
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Simulate live tick
  useEffect(() => {
    tickRef.current = setInterval(() => {
      setPrice(p => {
        const delta = (Math.random() - 0.49) * 2.5
        const next = Math.max(2200, Math.min(3300, p + delta))
        const diff = +(next - BASE_PRICE).toFixed(2)
        const pct  = +(diff / BASE_PRICE * 100).toFixed(2)
        setChange(diff)
        setChangePct(pct)
        return +next.toFixed(2)
      })
    }, 1800)
    return () => { if (tickRef.current) clearInterval(tickRef.current) }
  }, [])

  const isPositive = change >= 0

  async function quickBuy() {
    if (orderPlaced) return
    try {
      const res = await fetch('/api/portfolio/voice/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ symbol: 'RELIANCE', side: 'BUY', quantity: orderQty, order_type: 'MARKET' }),
      })
      const data = await res.json() as { symbol?: string; quantity?: number; execution_price?: number; detail?: string }
      if (!res.ok) { setOrderMsg(data.detail ?? 'Order failed'); return }
      setOrderPlaced(true)
      setOrderMsg(`✅ Bought ${data.quantity ?? orderQty} RELIANCE at ₹${Number(data.execution_price ?? price).toLocaleString('en-IN')}`)
      window.dispatchEvent(new CustomEvent('portfolio:voice-updated'))
    } catch {
      setOrderMsg('Unable to reach order service.')
    }
  }

  return (
    <div className="rsp-shell">
      {/* ── Header ── */}
      <div className="rsp-header">
        <button className="rsp-back" onClick={onBack} aria-label="Go back">
          <ArrowLeft size={20} />
        </button>
        <div className="rsp-company">
          <div className="rsp-logo">
            <Building2 size={22} color="#fff" />
          </div>
          <div>
            <h1 className="rsp-name">{COMPANY.name}</h1>
            <span className="rsp-badge">{COMPANY.exchange} · {COMPANY.symbol}</span>
          </div>
        </div>
        <div className="rsp-price-block">
          <span className="rsp-price">₹{price.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          <span className={`rsp-change ${isPositive ? 'up' : 'down'}`}>
            {isPositive ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            {isPositive ? '+' : ''}{change.toFixed(2)} ({isPositive ? '+' : ''}{changePct.toFixed(2)}%)
          </span>
        </div>
      </div>

      {/* ── Chart ── */}
      <div className="rsp-chart-wrap">
        <div className="rsp-chart-label-top">
          <span className="rsp-chart-title">1M Performance</span>
          <span className="rsp-chart-gain">{isPositive ? '+' : ''}{changePct.toFixed(2)}% today</span>
        </div>
        <div className="rsp-chart">
          {SPARK.map((h, i) => (
            <div
              key={i}
              className={`rsp-bar ${hoveredBar === i ? 'hovered' : ''}`}
              style={{ height: `${h}%`, background: hoveredBar === i ? '#1677e8' : (isPositive ? '#18c875' : '#f23555') }}
              onMouseEnter={() => setHoveredBar(i)}
              onMouseLeave={() => setHoveredBar(null)}
              title={`Day ${i + 1}`}
            />
          ))}
        </div>
        <div className="rsp-chart-axis">
          <span>30d ago</span><span>15d ago</span><span>Today</span>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="rsp-tabs">
        {(['overview', 'financials', 'news'] as const).map(t => (
          <button key={t} className={`rsp-tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      <div className="rsp-body">
        {tab === 'overview' && (
          <>
            {/* Key stats */}
            <div className="rsp-stats-grid">
              {[
                { label: 'Market Cap', value: `₹${COMPANY.marketCap}` },
                { label: 'P/E Ratio',  value: COMPANY.pe },
                { label: 'EPS (TTM)',  value: `₹${COMPANY.eps}` },
                { label: '52W High',   value: `₹${COMPANY.high52.toLocaleString('en-IN')}` },
                { label: '52W Low',    value: `₹${COMPANY.low52.toLocaleString('en-IN')}` },
                { label: 'Div Yield',  value: COMPANY.dividendYield },
                { label: 'Book Value', value: `₹${COMPANY.bookValue}` },
                { label: 'ROE',        value: `${COMPANY.roe}%` },
              ].map(stat => (
                <div key={stat.label} className="rsp-stat">
                  <span className="rsp-stat-label">{stat.label}</span>
                  <span className="rsp-stat-value">{stat.value}</span>
                </div>
              ))}
            </div>

            {/* Revenue segments */}
            <div className="rsp-card">
              <h3 className="rsp-card-title"><BarChart2 size={16} /> Revenue Segments</h3>
              <div className="rsp-segments">
                {SEGMENTS.map(seg => {
                  const Icon = seg.icon
                  return (
                    <div key={seg.label} className="rsp-segment-row">
                      <div className="rsp-segment-icon" style={{ background: seg.color + '22', color: seg.color }}>
                        <Icon size={15} />
                      </div>
                      <span className="rsp-segment-label">{seg.label}</span>
                      <div className="rsp-segment-bar-wrap">
                        <div className="rsp-segment-bar" style={{ width: `${seg.pct}%`, background: seg.color }} />
                      </div>
                      <span className="rsp-segment-pct">{seg.pct}%</span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* About */}
            <div className="rsp-card">
              <h3 className="rsp-card-title"><Info size={16} /> About</h3>
              <p className="rsp-about">
                Reliance Industries Limited is India's largest private-sector corporation, with interests spanning
                petrochemicals, oil & gas, retail, telecommunications, and media. Through Jio Platforms it operates
                India's largest 4G/5G network, and through Reliance Retail it runs one of the country's biggest
                consumer-goods chains. <span className="rsp-about-muted">Demo data only — not live financials.</span>
              </p>
            </div>
          </>
        )}

        {tab === 'financials' && (
          <div className="rsp-card">
            <h3 className="rsp-card-title">Key Financials (TTM)</h3>
            <table className="rsp-fin-table">
              <tbody>
                {[
                  ['Revenue', '₹9,74,864 Cr'],
                  ['Net Profit', '₹68,931 Cr'],
                  ['EBITDA', '₹1,76,201 Cr'],
                  ['EBITDA Margin', '18.1%'],
                  ['Debt / Equity', COMPANY.debtToEquity],
                  ['P/E Ratio', COMPANY.pe],
                  ['P/B Ratio', (price / COMPANY.bookValue).toFixed(2)],
                  ['EPS', `₹${COMPANY.eps}`],
                ].map(([k, v]) => (
                  <tr key={String(k)}>
                    <td className="rsp-fin-key">{k}</td>
                    <td className="rsp-fin-val">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="rsp-about-muted" style={{ marginTop: 10, fontSize: 11 }}>Demo data — not live financials.</p>
          </div>
        )}

        {tab === 'news' && (
          <div className="rsp-news-list">
            {NEWS.map((n, i) => (
              <div key={i} className="rsp-news-item">
                <span className="rsp-news-tag">{n.tag}</span>
                <p className="rsp-news-title">{n.title}</p>
                <span className="rsp-news-age">{n.age}</span>
              </div>
            ))}
          </div>
        )}

        {/* ── Buy panel ── */}
        <div className="rsp-buy-panel">
          <div className="rsp-buy-row">
            <span className="rsp-buy-label">Qty</span>
            <div className="rsp-qty-ctrl">
              <button onClick={() => setOrderQty(q => Math.max(1, q - 1))}>−</button>
              <span>{orderQty}</span>
              <button onClick={() => setOrderQty(q => q + 1)}>+</button>
            </div>
            <span className="rsp-buy-total">₹{(orderQty * price).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
          </div>
          <div className="rsp-buy-actions">
            <button
              className="rsp-btn-buy"
              onClick={quickBuy}
              disabled={orderPlaced}
            >
              {orderPlaced ? '✓ Order placed' : (
                <><TrendingUp size={16} /> Buy {orderQty} RELIANCE</>
              )}
            </button>
            {onVoiceBuy && (
              <button className="rsp-btn-voice" onClick={onVoiceBuy} title="Place via voice">
                🎙 Voice order
              </button>
            )}
          </div>
          {orderMsg && <p className="rsp-order-msg">{orderMsg}</p>}
          <p className="rsp-disclaimer">Demo only — no real money involved.</p>
        </div>
      </div>
    </div>
  )
}
