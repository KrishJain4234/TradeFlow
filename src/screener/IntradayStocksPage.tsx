import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Bookmark, ChevronDown, RefreshCw, SlidersHorizontal } from 'lucide-react'
import './intraday.css'

const API = import.meta.env.VITE_API_URL || (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://localhost:8000' : '')

type StockRow = {
  symbol: string
  name: string
  sub_sector: string
  sector: string
  close_price: number | null
  return_1d: number | null
  return_52w: number | null
  volume_1d: number | null
  volume_1w_diff: number | null
  price_history: number[]
  rsi_14: number | null
  macd_histogram: number | null
}

type SortKey = 'close_price' | 'return_1d' | 'volume_1d' | 'volume_1w_diff' | 'return_52w'
type PriceFilter = 'all' | 'up-1' | 'up-3' | 'down-1'
type PerformanceFilter = 'all' | 'positive' | 'negative'
type RsiFilter = 'all' | 'oversold' | 'neutral' | 'overbought'
type MacdFilter = 'all' | 'bullish' | 'bearish'

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const integer = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })

function csrfToken() {
  return document.cookie.split('; ').find(item => item.startsWith('tradeflow_csrf='))?.split('=').slice(1).join('=') || ''
}

type OrderPreview = { order_id: string; version: number; payload_hash: string; symbol: string; side: string; quantity: number; estimated_total: number; status: string }

function percentage(value: number | null) {
  if (value == null) return '—'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="intraday-no-chart">—</span>
  const min = Math.min(...values)
  const range = Math.max(...values) - min || 1
  const points = values.map((value, index) => `${(index / (values.length - 1)) * 100},${27 - ((value - min) / range) * 23}`).join(' ')
  const rising = values[values.length - 1] >= values[0]
  return (
    <svg className={`intraday-sparkline ${rising ? 'positive' : 'negative'}`} viewBox="0 0 100 30" role="img" aria-label={`${values.length}-day price trend`}>
      <polyline points={points} />
      <line className="intraday-sparkline-base" x1="0" y1="29" x2="100" y2="29" />
    </svg>
  )
}

function PerformanceTrack({ value }: { value: number | null }) {
  const position = value == null ? 50 : Math.max(0, Math.min(100, 50 + value / 2))
  return (
    <div className="intraday-performance-track" aria-label={`52-week performance ${percentage(value)}`} title={percentage(value)}>
      <span className="intraday-performance-low">L</span>
      <span className="intraday-performance-line"><i style={{ left: `${position}%` }} /></span>
      <span className="intraday-performance-high">H</span>
    </div>
  )
}

function ChangeCell({ row }: { row: StockRow }) {
  if (row.close_price == null || row.return_1d == null || row.return_1d <= -100) return <span className="intraday-neutral">—</span>
  const change = row.close_price - row.close_price / (1 + row.return_1d / 100)
  const positive = change >= 0
  return (
    <span className={positive ? 'intraday-positive' : 'intraday-negative'}>
      {positive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
      {positive ? '+' : '-'}{currency.format(Math.abs(change))} ({percentage(row.return_1d)})
    </span>
  )
}

export default function IntradayStocksPage() {
  const [rows, setRows] = useState<StockRow[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshingLive, setRefreshingLive] = useState(false)
  const [error, setError] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [sector, setSector] = useState('all')
  const [priceFilter, setPriceFilter] = useState<PriceFilter>('up-1')
  const [performanceFilter, setPerformanceFilter] = useState<PerformanceFilter>('all')
  const [rsiFilter, setRsiFilter] = useState<RsiFilter>('all')
  const [macdFilter, setMacdFilter] = useState<MacdFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('return_1d')
  const [sortDescending, setSortDescending] = useState(true)
  const [orderBusy, setOrderBusy] = useState<string | null>(null)
  const [orderMessage, setOrderMessage] = useState('')
  const request = useRef<AbortController | null>(null)
  const pollTimer = useRef<number | null>(null)
  const pollCount = useRef(0)

  const clearPoll = useCallback(() => {
    if (pollTimer.current !== null) {
      window.clearTimeout(pollTimer.current)
      pollTimer.current = null
    }
  }, [])

  const refresh = useCallback(async (forceRefresh = false, isPoll = false) => {
    if (!isPoll) {
      request.current?.abort()
      request.current = new AbortController()
      setLoading(true)
      setError('')
      pollCount.current = 0
      clearPoll()
    }
    const controller = request.current
    try {
      const url = forceRefresh
        ? `${API}/api/screener/stocks?per_page=100&refresh=true`
        : `${API}/api/screener/stocks?per_page=100`
      const response = await fetch(url, { signal: controller?.signal })
      if (!response.ok) throw new Error('Market data request failed')
      const payload = await response.json() as { results?: StockRow[]; refreshing?: boolean }
      setRows(payload.results ?? [])

      const isRefreshing = Boolean(payload.refreshing)
      setRefreshingLive(isRefreshing)
      if (isRefreshing && pollCount.current < 20) {
        pollCount.current += 1
        pollTimer.current = window.setTimeout(() => {
          void refresh(false, true)
        }, 3000)
      }
    } catch (reason) {
      if (reason instanceof Error && reason.name !== 'AbortError' && !isPoll) {
        setRows([])
        setError('Could not load intraday market data. Check your connection and refresh.')
      }
      setRefreshingLive(false)
    } finally {
      if (!isPoll && !controller?.signal.aborted) setLoading(false)
    }
  }, [clearPoll])

  useEffect(() => {
    void refresh(false, false)
    return () => {
      request.current?.abort()
      clearPoll()
    }
  }, [refresh, clearPoll])

  const sectors = useMemo(() => [...new Set(rows.map(row => row.sector).filter(Boolean))].sort(), [rows])
  const filteredRows = useMemo(() => rows
    .filter(row => sector === 'all' || row.sector === sector)
    .filter(row => {
      if (priceFilter === 'up-1') return row.return_1d != null && row.return_1d > 1
      if (priceFilter === 'up-3') return row.return_1d != null && row.return_1d > 3
      if (priceFilter === 'down-1') return row.return_1d != null && row.return_1d < -1
      return true
    })
    .filter(row => {
      if (performanceFilter === 'positive') return row.return_52w != null && row.return_52w >= 0
      if (performanceFilter === 'negative') return row.return_52w != null && row.return_52w < 0
      return true
    })
    .filter(row => {
      if (rsiFilter === 'oversold') return row.rsi_14 != null && row.rsi_14 < 30
      if (rsiFilter === 'neutral') return row.rsi_14 != null && row.rsi_14 >= 30 && row.rsi_14 <= 70
      if (rsiFilter === 'overbought') return row.rsi_14 != null && row.rsi_14 > 70
      return true
    })
    .filter(row => {
      if (macdFilter === 'bullish') return row.macd_histogram != null && row.macd_histogram >= 0
      if (macdFilter === 'bearish') return row.macd_histogram != null && row.macd_histogram < 0
      return true
    })
    .sort((left, right) => {
      const a = left[sortKey]
      const b = right[sortKey]
      if (a == null && b == null) return left.symbol.localeCompare(right.symbol)
      if (a == null) return 1
      if (b == null) return -1
      return (sortDescending ? -1 : 1) * (a - b)
    }), [rows, sector, priceFilter, performanceFilter, rsiFilter, macdFilter, sortKey, sortDescending])

  function sortBy(key: SortKey) {
    if (sortKey === key) setSortDescending(value => !value)
    else {
      setSortKey(key)
      setSortDescending(true)
    }
  }

  function clearFilters() {
    setSector('all')
    setPriceFilter('all')
    setPerformanceFilter('all')
    setRsiFilter('all')
    setMacdFilter('all')
  }

  async function placeIntradayOrder(row: StockRow, side: 'BUY' | 'SELL') {
    if (orderBusy) return
    const action = side === 'BUY' ? 'Buy' : 'Sell'
    if (!window.confirm(`${action} 1 share of ${row.symbol} at the current market price?`)) return
    setOrderBusy(`${row.symbol}:${side}`)
    setOrderMessage('')
    try {
      const previewResponse = await fetch(`${API}/api/orders/preview`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({ symbol: row.symbol, side, quantity: 1, order_type: 'MARKET' }),
      })
      const previewPayload = await previewResponse.json().catch(() => ({})) as { detail?: string } & Partial<OrderPreview>
      if (!previewResponse.ok) throw new Error(previewPayload.detail || 'The order could not be prepared.')
      const approvalResponse = await fetch(`${API}/api/orders/${previewPayload.order_id}/approve`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken(), 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ version: previewPayload.version, payload_hash: previewPayload.payload_hash, method: 'UI' }),
      })
      const approvalPayload = await approvalResponse.json().catch(() => ({})) as { detail?: string } & Partial<OrderPreview>
      if (!approvalResponse.ok) throw new Error(approvalPayload.detail || 'The order could not be executed.')
      window.dispatchEvent(new CustomEvent('portfolio:voice-updated'))
      setOrderMessage(`${action} order filled for ${row.symbol}. Your portfolio has been updated.`)
    } catch (reason) {
      setOrderMessage(reason instanceof Error ? reason.message : 'The order could not be completed.')
    } finally {
      setOrderBusy(null)
    }
  }

  function sortLabel(key: SortKey, label: string) {
    return (
      <button className="intraday-sort-button" onClick={() => sortBy(key)}>
        {label}<span aria-hidden="true">{sortKey === key ? (sortDescending ? ' ↓' : ' ↑') : ' ↕'}</span>
      </button>
    )
  }

  return (
    <section className="intraday-page">
      <header className="intraday-header">
        <div className="intraday-title-wrap">
          <h1>Intraday Stocks Screener</h1>
          <button className="intraday-refresh" aria-label="Refresh intraday stocks" onClick={() => void refresh(true, false)} disabled={loading || refreshingLive} title={refreshingLive ? 'Updating live data…' : 'Refresh'}>
            <RefreshCw size={17} className={loading || refreshingLive ? 'intraday-spin' : ''} />
          </button>
        </div>
        <div className="intraday-toolbar">
          <div className="intraday-extra-wrap">
            <button className={`intraday-filter-icon ${filtersOpen ? 'active' : ''}`} aria-label="More filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(value => !value)}>
              <SlidersHorizontal size={17} />
            </button>
            {filtersOpen && (
              <label className="intraday-sector-filter">
                Sector
                <select value={sector} onChange={event => setSector(event.target.value)}>
                  <option value="all">All sectors</option>
                  {sectors.map(item => <option value={item} key={item}>{item}</option>)}
                </select>
              </label>
            )}
          </div>
          <span className="intraday-toolbar-divider" />
          <label className="intraday-filter-pill">
            <select aria-label="Price change filter" value={priceFilter} onChange={event => setPriceFilter(event.target.value as PriceFilter)}>
              <option value="all">Any price change</option>
              <option value="up-1">Price change &gt;1%</option>
              <option value="up-3">Price change &gt;3%</option>
              <option value="down-1">Price change &lt;-1%</option>
            </select>
            <ChevronDown size={14} />
          </label>
          <label className="intraday-filter-pill">
            <select aria-label="52-week performance filter" value={performanceFilter} onChange={event => setPerformanceFilter(event.target.value as PerformanceFilter)}>
              <option value="all">52W Performance</option>
              <option value="positive">Positive performance</option>
              <option value="negative">Negative performance</option>
            </select>
            <ChevronDown size={14} />
          </label>
          <label className="intraday-filter-pill">
            <select aria-label="RSI filter" value={rsiFilter} onChange={event => setRsiFilter(event.target.value as RsiFilter)}>
              <option value="all">RSI</option>
              <option value="oversold">Oversold (&lt;30)</option>
              <option value="neutral">Neutral (30-70)</option>
              <option value="overbought">Overbought (&gt;70)</option>
            </select>
            <ChevronDown size={14} />
          </label>
          <label className="intraday-filter-pill">
            <select aria-label="MACD filter" value={macdFilter} onChange={event => setMacdFilter(event.target.value as MacdFilter)}>
              <option value="all">MACD</option>
              <option value="bullish">Bullish</option>
              <option value="bearish">Bearish</option>
            </select>
            <ChevronDown size={14} />
          </label>
          <button className="intraday-clear" onClick={clearFilters}>Clear all</button>
          <span className="intraday-result-count">{loading ? 'Loading…' : `${filteredRows.length} stocks`}</span>
        </div>
      </header>

      <div className="intraday-table-wrap">
        <table className="intraday-table">
          <thead>
            <tr>
              <th className="intraday-company-heading">Company</th>
              <th aria-label="Price trend" />
              <th>{sortLabel('close_price', 'Market price')}</th>
              <th>{sortLabel('return_1d', '1D price change')}</th>
              <th>{sortLabel('volume_1d', '1D volume')}</th>
              <th>{sortLabel('volume_1w_diff', '1W avg vol diff')}</th>
              <th>{sortLabel('return_52w', '52W performance')}</th>
              <th aria-label="52-week range" />
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {loading && !rows.length
              ? Array.from({ length: 6 }, (_, index) => <tr className="intraday-loading-row" key={index}><td colSpan={9}>Loading market data…</td></tr>)
              : error
                ? <tr><td className="intraday-empty" colSpan={9}>{error}</td></tr>
                : !filteredRows.length
                  ? <tr><td className="intraday-empty" colSpan={9}>No stocks match these filters. Try clearing filters.</td></tr>
                  : filteredRows.map(row => {
                    const positive = (row.return_1d ?? 0) >= 0
                    return (
                      <tr key={row.symbol}>
                        <td className="intraday-company">
                          <span className="intraday-company-mark" aria-hidden="true">{row.name.trim().charAt(0).toUpperCase()}</span>
                          <span className="intraday-company-name"><strong>{row.name}</strong><small>{row.symbol}</small></span>
                        </td>
                        <td className="intraday-chart-cell"><Sparkline values={row.price_history ?? []} /></td>
                        <td className="intraday-price">{row.close_price == null ? '—' : currency.format(row.close_price)}</td>
                        <td><ChangeCell row={row} /></td>
                        <td>{row.volume_1d == null ? '—' : integer.format(row.volume_1d)}</td>
                        <td className={row.volume_1w_diff == null ? 'intraday-neutral' : row.volume_1w_diff >= 0 ? 'intraday-positive' : 'intraday-negative'}>
                          {percentage(row.volume_1w_diff)}
                        </td>
                        <td className={row.return_52w == null ? 'intraday-neutral' : row.return_52w >= 0 ? 'intraday-positive' : 'intraday-negative'}>
                          {percentage(row.return_52w)}
                        </td>
                        <td><PerformanceTrack value={row.return_52w} /></td>
                        <td className="intraday-actions">
                          <button aria-label={`Bookmark ${row.symbol}`} title="Bookmark for later" disabled><Bookmark size={16} /></button>
                          <button className="intraday-buy" title={`Buy 1 share of ${row.symbol}`} onClick={() => void placeIntradayOrder(row, 'BUY')} disabled={orderBusy !== null}>B</button>
                          <button className="intraday-sell" title={`Sell 1 share of ${row.symbol}`} onClick={() => void placeIntradayOrder(row, 'SELL')} disabled={orderBusy !== null}>S</button>
                        </td>
                      </tr>
                    )
                  })}
          </tbody>
        </table>
      </div>
      {orderMessage && <p className="intraday-order-message" role="status">{orderMessage}</p>}
      <p className="intraday-disclaimer">Market data may be delayed. RSI and MACD are computed from available daily price history and are not investment recommendations.</p>
    </section>
  )
}
