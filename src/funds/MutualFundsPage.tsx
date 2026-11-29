import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Mic, Search, ShieldAlert, Star, TrendingUp } from 'lucide-react'
import { MUTUAL_FUNDS, type MutualFund } from './mutualFundsData'

type MutualFundsPageProps = {
  selectedSlug: string | null
  onSelectFund: (slug: string | null) => void
  onBackHome: () => void
  onAskVoice: (prompt: string) => void
}

const CATEGORIES = ['All', 'Flexi Cap', 'Large Cap', 'Mid Cap', 'Small Cap'] as const

export default function MutualFundsPage({
  selectedSlug,
  onSelectFund,
  onBackHome,
  onAskVoice,
}: MutualFundsPageProps) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All')

  const selectedFund: MutualFund | undefined = useMemo(
    () => (selectedSlug ? MUTUAL_FUNDS.find(f => f.slug === selectedSlug) : undefined),
    [selectedSlug],
  )

  const filteredFunds = useMemo(() => {
    const q = query.trim().toLowerCase()
    return MUTUAL_FUNDS.filter(fund => {
      const catMatch = category === 'All' || fund.category.toLowerCase().includes(category.toLowerCase())
      const textMatch =
        !q ||
        fund.name.toLowerCase().includes(q) ||
        fund.amc.toLowerCase().includes(q) ||
        fund.category.toLowerCase().includes(q)
      return catMatch && textMatch
    })
  }, [query, category])

  if (selectedFund) {
    return (
      <section className="mf-page">
        <div className="mf-topbar">
          <button type="button" className="mf-back-btn" onClick={() => onSelectFund(null)}>
            <ArrowLeft size={16} /> All mutual funds
          </button>
          <button type="button" className="mf-back-btn" onClick={onBackHome}>
            Back to dashboard
          </button>
        </div>

        <header className="mf-detail-hero">
          <div>
            <span className="mf-kicker">{selectedFund.amc} · {selectedFund.category}</span>
            <h1>{selectedFund.name}</h1>
            <p className="mf-plan">{selectedFund.plan} · Benchmark: {selectedFund.benchmark}</p>
            <p className="mf-summary">{selectedFund.summary}</p>
          </div>
          <div className="mf-nav-box">
            <span>NAV ({selectedFund.navDate})</span>
            <strong>₹{selectedFund.nav.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
            <em className={selectedFund.dayChangePct >= 0 ? 'up' : 'down'}>
              {selectedFund.dayChangePct >= 0 ? '+' : ''}{selectedFund.dayChangePct.toFixed(2)}% (1D)
            </em>
            <button
              type="button"
              className="mf-ai-btn"
              onClick={() => onAskVoice(`Give me an overview and recent news for ${selectedFund.name}`)}
            >
              <Mic size={15} /> Ask AI about this fund
            </button>
          </div>
        </header>

        <div className="mf-metrics-grid">
          <article className="mf-metric-card">
            <span>1Y Return</span>
            <strong className="up">+{selectedFund.returns1Y.toFixed(1)}%</strong>
          </article>
          <article className="mf-metric-card">
            <span>3Y CAGR</span>
            <strong className="up">+{selectedFund.returns3Y.toFixed(1)}%</strong>
          </article>
          <article className="mf-metric-card">
            <span>5Y CAGR</span>
            <strong className="up">+{selectedFund.returns5Y.toFixed(1)}%</strong>
          </article>
          <article className="mf-metric-card">
            <span>Expense Ratio</span>
            <strong>{selectedFund.expenseRatio.toFixed(2)}%</strong>
          </article>
          <article className="mf-metric-card">
            <span>Fund Size (AUM)</span>
            <strong>₹{selectedFund.aumCr.toLocaleString('en-IN')} Cr</strong>
          </article>
          <article className="mf-metric-card">
            <span>Min SIP / Lumpsum</span>
            <strong>₹{selectedFund.minSip} / ₹{selectedFund.minLumpsum}</strong>
          </article>
        </div>

        <div className="mf-detail-grid">
          <section className="mf-card">
            <div className="mf-card-head">
              <h3>Top Holdings</h3>
              <span>Weight %</span>
            </div>
            <div className="mf-holdings-list">
              {selectedFund.topHoldings.map(item => (
                <div key={item.name} className="mf-holding-row">
                  <div>
                    <strong>{item.name}</strong>
                    <small>{item.sector}</small>
                  </div>
                  <b>{item.weight.toFixed(1)}%</b>
                </div>
              ))}
            </div>
          </section>

          <section className="mf-card">
            <div className="mf-card-head">
              <h3>Sector Allocation &amp; Fund Facts</h3>
              <span>{selectedFund.riskLevel} Risk</span>
            </div>
            <div className="mf-sectors-list">
              {selectedFund.sectorAllocation.map(sec => (
                <div key={sec.sector} className="mf-sector-row">
                  <div className="mf-sector-labels">
                    <span>{sec.sector}</span>
                    <b>{sec.weight.toFixed(1)}%</b>
                  </div>
                  <div className="mf-sector-bar">
                    <span style={{ width: `${Math.min(100, sec.weight * 2.2)}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="mf-facts">
              <div><span>Fund Manager</span><strong>{selectedFund.fundManager}</strong></div>
              <div><span>Exit Load</span><strong>{selectedFund.exitLoad}</strong></div>
              <div>
                <span>Riskometer</span>
                <strong><ShieldAlert size={14} /> {selectedFund.riskLevel}</strong>
              </div>
              <div>
                <span>Rating</span>
                <strong><Star size={14} /> {selectedFund.rating} / 5</strong>
              </div>
            </div>
          </section>
        </div>
      </section>
    )
  }

  return (
    <section className="mf-page">
      <div className="mf-topbar">
        <button type="button" className="mf-back-btn" onClick={onBackHome}>
          <ArrowLeft size={16} /> Back to dashboard
        </button>
      </div>

      <header className="mf-hero">
        <div>
          <span className="mf-kicker">MUTUAL FUNDS · DIRECT GROWTH</span>
          <h1>Explore top Indian mutual funds</h1>
          <p>Compare 1Y, 3Y, and 5Y CAGR, expense ratios, AUM, and underlying stock holdings.</p>
        </div>
        <div className="mf-search-wrap">
          <Search size={16} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search e.g. HDFC Flexi Cap, Small Cap…"
            aria-label="Search mutual funds"
          />
        </div>
      </header>

      <div className="mf-filter-pills">
        {CATEGORIES.map(cat => (
          <button
            key={cat}
            type="button"
            className={category === cat ? 'active' : ''}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="mf-grid">
        {filteredFunds.map(fund => (
          <article key={fund.slug} className="mf-fund-card" onClick={() => onSelectFund(fund.slug)}>
            <div className="mf-fund-top">
              <span className="mf-cat-badge">{fund.category}</span>
              <span className="mf-rating"><Star size={12} /> {fund.rating}.0</span>
            </div>
            <h3>{fund.name}</h3>
            <p className="mf-amc">{fund.amc} · {fund.plan}</p>
            <div className="mf-fund-stats">
              <div>
                <span>NAV</span>
                <strong>₹{fund.nav.toLocaleString('en-IN')}</strong>
              </div>
              <div>
                <span>3Y CAGR</span>
                <strong className="up"><TrendingUp size={13} /> +{fund.returns3Y}%</strong>
              </div>
              <div>
                <span>Expense</span>
                <strong>{fund.expenseRatio}%</strong>
              </div>
            </div>
            <button type="button" className="mf-card-link">
              View fund details <ArrowUpRight size={14} />
            </button>
          </article>
        ))}
      </div>
    </section>
  )
}
