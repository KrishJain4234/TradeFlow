import { useEffect, useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, RefreshCw, Search, SlidersHorizontal } from 'lucide-react'
import './market.css'

type Quote = { symbol: string; price: number; previous_close: number; change: number; change_percent: number | null; data_timestamp?: string }
type Props = { mode: 'stocks' | 'screener'; onBackHome: () => void }

const API = import.meta.env.VITE_API_URL || (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://localhost:8000' : '')
const money = (value: number) => `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

export default function MarketPage({ mode }: Props) {
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [query, setQuery] = useState('')
  const [sector, setSector] = useState('All')
  const [loading, setLoading] = useState(false)
  const [source, setSource] = useState('Loading market data')

  async function refresh() {
    setLoading(true)
    try {
      const response = await fetch(`${API}/api/market/live`)
      if (!response.ok) throw new Error('market data unavailable')
      const payload = await response.json() as { quotes?: Quote[]; provider?: string }
      const liveQuotes = payload.quotes ?? []
      setQuotes(liveQuotes)
      setSource(liveQuotes.length ? (payload.provider === 'yfinance' ? 'Yahoo Finance' : payload.provider || 'Market data') : 'Market data unavailable')
    } catch {
      setQuotes([])
      setSource('Market data unavailable')
    } finally { setLoading(false) }
  }

  useEffect(() => { void refresh() }, [])

  const visible = useMemo(() => quotes
    .filter(q => !query || q.symbol.toLowerCase().includes(query.toLowerCase()))
    .filter(q => sector === 'All' || (sector === 'Gainers' ? (q.change_percent ?? 0) >= 0 : (q.change_percent ?? 0) < 0))
    .sort((a, b) => mode === 'screener' ? (b.change_percent ?? 0) - (a.change_percent ?? 0) : a.symbol.localeCompare(b.symbol)), [quotes, query, sector, mode])

  return <section className="market-page">
    <div className="market-page-header">
      <div><span className="section-kicker">INDIAN MARKETS · {source.toUpperCase()}</span><h1>{mode === 'screener' ? 'Stock screener' : 'Stocks and market quotes'}</h1><p>{mode === 'screener' ? 'Scan the latest available quotes by momentum and performance.' : 'Search NSE symbols and review the latest available market prices.'}</p></div>
      <button className="market-refresh" onClick={() => void refresh()} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''} /> Refresh</button>
    </div>
    <div className="market-toolbar"><label><Search size={15} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search symbols…" /></label><div className="market-filters"><SlidersHorizontal size={15} />{['All', 'Gainers', 'Losers'].map(item => <button key={item} className={sector === item ? 'active' : ''} onClick={() => setSector(item)}>{item}</button>)}</div></div>
    <div className="market-table-wrap"><table className="market-table"><thead><tr><th>Symbol</th><th>Last price</th><th>Change</th><th>Change %</th><th>Source time</th></tr></thead><tbody>{visible.map(q => { const up = (q.change_percent ?? 0) >= 0; return <tr key={q.symbol}><td><strong>{q.symbol}</strong><small>NSE</small></td><td>{money(q.price)}</td><td className={up ? 'market-up' : 'market-down'}>{up ? '+' : ''}{money(q.change)}</td><td className={up ? 'market-up' : 'market-down'}>{up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{q.change_percent == null ? '—' : `${up ? '+' : ''}${q.change_percent.toFixed(2)}%`}</td><td>{q.data_timestamp ? new Date(q.data_timestamp).toLocaleString('en-IN') : 'Yahoo Finance'}</td></tr> })}</tbody></table>{!visible.length && <div className="market-empty">{loading ? 'Loading market quotes…' : quotes.length ? 'No symbols match this filter.' : 'Live market quotes are unavailable. Check the backend connection and refresh.'}</div>}</div>
    <p className="market-disclaimer">Quotes are read-only and may be delayed. Upstox integration is isolated behind the backend market provider boundary and can be enabled when your account access is ready.</p>
  </section>
}
