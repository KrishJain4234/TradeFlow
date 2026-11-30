import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Edit2, Info, RefreshCw, Share2, Save } from 'lucide-react'
import './screener.css'

const API = import.meta.env.VITE_API_URL || (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://localhost:8000' : '')

type StockRow = {
  symbol: string
  name: string
  sub_sector: string
  sector: string
  market_cap_cr: number | null
  close_price: number | null
  pe_ratio: number | null
  return_1m: number | null
  return_1d: number | null
  roe: number | null
  pb_ratio: number | null
}

type SortKey = 'market_cap_cr' | 'close_price' | 'pe_ratio' | 'return_1m' | 'return_1d' | 'roe' | 'pb_ratio'

type Filters = {
  sector: string
  marketCapMin: string
  marketCapMax: string
  peMax: string
  capType: 'All' | 'Smallcap' | 'Midcap' | 'Largecap'
  universe: 'All' | 'NSE' | 'BSE'
}

const CAP_RANGES: Record<string, [number, number]> = {
  Smallcap: [0, 5000],
  Midcap: [5000, 20000],
  Largecap: [20000, 10_000_000],
}

function fmt(val: number | null, digits = 2): string {
  if (val == null) return '—'
  return val.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function fmtCap(val: number | null): string {
  if (val == null) return '—'
  return val.toLocaleString('en-IN', { maximumFractionDigits: 2 })
}

function RetCell({ val }: { val: number | null }) {
  if (val == null) return <span className="ret-neutral">—</span>
  const cls = val > 0 ? 'ret-positive' : val < 0 ? 'ret-negative' : 'ret-neutral'
  return <span className={cls}>{val > 0 ? '+' : ''}{val.toFixed(2)}%</span>
}

type FilterGroupProps = {
  label: string
  defaultOpen?: boolean
  children: React.ReactNode
}
function FilterGroup({ label, defaultOpen = false, children }: FilterGroupProps) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="screener-filter-group">
      <button className={`screener-filter-toggle ${open ? 'open' : ''}`} onClick={() => setOpen(o => !o)}>
        {label}
        <span className="toggle-arrow">▼</span>
      </button>
      {open && <div className="screener-filter-body">{children}</div>}
    </div>
  )
}

export default function StockScreenerPage({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<StockRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [refreshingLive, setRefreshingLive] = useState(false)
  const [asOf, setAsOf] = useState<string | null>(null)
  const [sortBy, setSortBy] = useState<SortKey>('market_cap_cr')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [filters, setFilters] = useState<Filters>({
    sector: '',
    marketCapMin: '',
    marketCapMax: '',
    peMax: '',
    capType: 'All',
    universe: 'All',
  })
  const [note, setNote] = useState('')
  const perPage = 20
  const abortRef = useRef<AbortController | null>(null)
  const pollTimer = useRef<number | null>(null)
  const pollCount = useRef(0)

  const clearPoll = useCallback(() => {
    if (pollTimer.current !== null) {
      window.clearTimeout(pollTimer.current)
      pollTimer.current = null
    }
  }, [])

  const hasFilters =
    filters.sector !== '' ||
    filters.marketCapMin !== '' ||
    filters.marketCapMax !== '' ||
    filters.peMax !== '' ||
    filters.capType !== 'All'

  const fetchData = useCallback(async (
    pg: number,
    sb: SortKey,
    sd: 'asc' | 'desc',
    f: Filters,
    forceRefresh = false,
    isPoll = false,
  ) => {
    if (!isPoll) {
      if (abortRef.current) abortRef.current.abort()
      abortRef.current = new AbortController()
      setLoading(true)
      pollCount.current = 0
      clearPoll()
    }
    try {
      const params = new URLSearchParams({
        sort_by: sb,
        sort_dir: sd,
        page: String(pg),
        per_page: String(perPage),
      })
      if (f.sector) params.set('sector', f.sector)
      if (forceRefresh) params.set('refresh', 'true')

      let capMin = f.marketCapMin
      let capMax = f.marketCapMax
      if (f.capType !== 'All') {
        const [mn, mx] = CAP_RANGES[f.capType]
        capMin = String(mn)
        capMax = String(mx)
      }
      if (capMin) params.set('market_cap_min', capMin)
      if (capMax) params.set('market_cap_max', capMax)
      if (f.peMax) params.set('pe_max', f.peMax)

      const res = await fetch(`${API}/api/screener/stocks?${params}`, {
        signal: abortRef.current?.signal,
      })
      if (!res.ok) throw new Error('screener error')
      const json = await res.json() as { results: StockRow[]; total: number; as_of: string; refreshing?: boolean }
      setRows(json.results)
      setTotal(json.total)
      setAsOf(json.as_of)

      const isRefreshing = Boolean(json.refreshing)
      setRefreshingLive(isRefreshing)
      if (isRefreshing && pollCount.current < 20) {
        pollCount.current += 1
        pollTimer.current = window.setTimeout(() => {
          void fetchData(pg, sb, sd, f, false, true)
        }, 3000)
      }
    } catch (e: unknown) {
      if (e instanceof Error && e.name !== 'AbortError' && !isPoll) {
        setRows([])
        setTotal(0)
      }
      setRefreshingLive(false)
    } finally {
      if (!isPoll) setLoading(false)
    }
  }, [clearPoll])

  useEffect(() => {
    void fetchData(page, sortBy, sortDir, filters, false, false)
    return () => clearPoll()
  }, [fetchData, page, sortBy, sortDir, filters, clearPoll])

  function handleSort(key: SortKey) {
    if (sortBy === key) {
      setSortDir(d => d === 'desc' ? 'asc' : 'desc')
    } else {
      setSortBy(key)
      setSortDir('desc')
    }
    setPage(1)
  }

  function resetFilters() {
    setFilters({ sector: '', marketCapMin: '', marketCapMax: '', peMax: '', capType: 'All', universe: 'All' })
    setPage(1)
  }

  function thArrow(key: SortKey) {
    if (sortBy !== key) return <span className="sort-arrow">↕</span>
    return <span className="sort-arrow">{sortDir === 'desc' ? '↓' : '↑'}</span>
  }

  function thCls(key: SortKey) {
    return sortBy === key ? 'sorted' : ''
  }

  const totalPages = Math.ceil(total / perPage)
  const start = (page - 1) * perPage + 1
  const end = Math.min(page * perPage, total)

  const asOfLabel = asOf
    ? new Date(asOf).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) + ' IST'
    : '—'

  return (
    <div className="screener-shell">
      {/* ── Sidebar ───────────────────────────────────── */}
      <aside className="screener-sidebar">
        <div className="screener-filter-header">
          <span>{hasFilters ? 'Filters applied' : 'No filters applied'}</span>
          <button className="screener-reset-btn" onClick={resetFilters}>Reset all</button>
        </div>

        <FilterGroup label="Stock Universe">
          <div className="screener-pills">
            {(['All', 'NSE', 'BSE'] as const).map(u => (
              <button
                key={u}
                className={`screener-pill ${filters.universe === u ? 'active' : ''}`}
                onClick={() => setFilters(f => ({ ...f, universe: u }))}
              >{u}</button>
            ))}
          </div>
        </FilterGroup>

        <FilterGroup label="Sector">
          <div className="screener-pills" style={{ flexDirection: 'column', gap: 4 }}>
            {['', 'Technology', 'Financial Services', 'Energy', 'Consumer Defensive', 'Communication', 'Industrials', 'Healthcare', 'Basic Materials'].map(s => (
              <button
                key={s || 'All'}
                className={`screener-pill ${filters.sector === s ? 'active' : ''}`}
                onClick={() => { setFilters(f => ({ ...f, sector: s })); setPage(1) }}
              >{s || 'All'}</button>
            ))}
          </div>
        </FilterGroup>

        <FilterGroup label="Market Cap" defaultOpen>
          <div className="screener-range-row">
            <input
              type="number"
              placeholder="0.00"
              value={filters.marketCapMin}
              onChange={e => { setFilters(f => ({ ...f, marketCapMin: e.target.value, capType: 'All' })); setPage(1) }}
            />
            <span>to</span>
            <input
              type="number"
              placeholder="1871008.81"
              value={filters.marketCapMax}
              onChange={e => { setFilters(f => ({ ...f, marketCapMax: e.target.value, capType: 'All' })); setPage(1) }}
            />
          </div>
          <div className="screener-pills">
            {(['Smallcap', 'Midcap', 'Largecap'] as const).map(c => (
              <button
                key={c}
                className={`screener-pill ${filters.capType === c ? 'active' : ''}`}
                onClick={() => { setFilters(f => ({ ...f, capType: c, marketCapMin: '', marketCapMax: '' })); setPage(1) }}
              >{c}</button>
            ))}
          </div>
        </FilterGroup>

        <FilterGroup label="Close Price (Rs)">
          <div className="screener-range-row">
            <input type="number" placeholder="Min" />
            <span>to</span>
            <input type="number" placeholder="Max" />
          </div>
        </FilterGroup>

        <FilterGroup label="PE Ratio">
          <div className="screener-range-row">
            <input type="number" placeholder="Min" />
            <span>to</span>
            <input
              type="number"
              placeholder="Max"
              value={filters.peMax}
              onChange={e => { setFilters(f => ({ ...f, peMax: e.target.value })); setPage(1) }}
            />
          </div>
        </FilterGroup>

        <FilterGroup label="1M Return (%)">
          <div className="screener-range-row">
            <input type="number" placeholder="Min" />
            <span>to</span>
            <input type="number" placeholder="Max" />
          </div>
        </FilterGroup>

        <FilterGroup label="1D Return (%)">
          <div className="screener-range-row">
            <input type="number" placeholder="Min" />
            <span>to</span>
            <input type="number" placeholder="Max" />
          </div>
        </FilterGroup>

        <FilterGroup label="Return on Equity (%)">
          <div className="screener-range-row">
            <input type="number" placeholder="Min" />
            <span>to</span>
            <input type="number" placeholder="Max" />
          </div>
        </FilterGroup>

        <FilterGroup label="PB Ratio">
          <div className="screener-range-row">
            <input type="number" placeholder="Min" />
            <span>to</span>
            <input type="number" placeholder="Max" />
          </div>
        </FilterGroup>

        <button className="screener-add-filter">+ Add Filter</button>
      </aside>

      {/* ── Main Panel ────────────────────────────────── */}
      <div className="screener-main">
        <div className="screener-top-bar">
          <div className="screener-title-row">
            <h1>Stock Screener</h1>
            <input
              className="screener-note-input"
              type="text"
              placeholder='Add a note to remember why you created this – e.g., "Large-cap, low PE", "Auto sector picks" or "Tracking renewable energy".'
              value={note}
              onChange={e => setNote(e.target.value)}
            />
            <div className="screener-actions">
              <button className="screener-icon-btn" title="Edit"><Edit2 size={14} /></button>
              <button className="screener-icon-btn" title="Share"><Share2 size={14} /></button>
              <button className="screener-save-btn"><Save size={13} style={{ marginRight: 4 }} />Save</button>
            </div>
          </div>

          <div className="screener-meta-row">
            <span className="screener-count">
              {loading && rows.length === 0
                ? 'Loading…'
                : total > 0
                  ? <>Showing <strong>{start} – {end}</strong> of <strong>{total}</strong> results</>
                  : 'No results'}
            </span>
            <span className="screener-updated">
              <Info size={12} /> last updated at {asOfLabel}{refreshingLive ? ' · Updating live…' : ''}
            </span>
            <button className="screener-export-btn">
              <Download size={13} /> Export
            </button>
            <button
              className="screener-icon-btn"
              title="Refresh"
              onClick={() => void fetchData(page, sortBy, sortDir, filters, true, false)}
              disabled={loading || refreshingLive}
            >
              <RefreshCw size={13} className={loading || refreshingLive ? 'spin' : ''} />
            </button>
          </div>
        </div>

        <div className="screener-table-wrap">
          <table className="screener-table">
            <thead>
              <tr>
                <th style={{ width: 32 }}>#</th>
                <th>Name</th>
                <th>Sub Sector</th>
                <th className={thCls('market_cap_cr')} onClick={() => handleSort('market_cap_cr')}>
                  Market Cap {thArrow('market_cap_cr')}
                </th>
                <th className={thCls('close_price')} onClick={() => handleSort('close_price')}>
                  Close Price {thArrow('close_price')}
                </th>
                <th className={thCls('pe_ratio')} onClick={() => handleSort('pe_ratio')}>
                  PE Ratio {thArrow('pe_ratio')}
                </th>
                <th className={thCls('return_1m')} onClick={() => handleSort('return_1m')}>
                  1M Return {thArrow('return_1m')}
                </th>
                <th className={thCls('return_1d')} onClick={() => handleSort('return_1d')}>
                  1D Return {thArrow('return_1d')}
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0
                ? Array.from({ length: 12 }).map((_, i) => (
                    <tr key={i} className="screener-skeleton">
                      <td>&nbsp;</td>
                      <td style={{ width: 180 }}>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</td>
                      <td>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</td>
                      <td>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</td>
                      <td>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</td>
                      <td>&nbsp;&nbsp;&nbsp;&nbsp;</td>
                      <td>&nbsp;&nbsp;&nbsp;&nbsp;</td>
                      <td>&nbsp;&nbsp;&nbsp;&nbsp;</td>
                    </tr>
                  ))
                : rows.length === 0
                  ? (
                    <tr>
                      <td colSpan={8}>
                        <div className="screener-empty">
                          No stocks match your filters. Try resetting them.
                        </div>
                      </td>
                    </tr>
                  )
                  : rows.map((row, idx) => (
                    <tr key={row.symbol}>
                      <td className="row-num">{start + idx}</td>
                      <td className="name-cell">
                        <span className="stock-name">{row.name}</span>
                        <span className="stock-symbol">{row.symbol}</span>
                      </td>
                      <td className="sub-sector-cell">{row.sub_sector}</td>
                      <td className="market-cap-cell">{fmtCap(row.market_cap_cr)}</td>
                      <td className="close-cell">₹{fmt(row.close_price)}</td>
                      <td className="pe-cell">{fmt(row.pe_ratio)}</td>
                      <td><RetCell val={row.return_1m} /></td>
                      <td><RetCell val={row.return_1d} /></td>
                    </tr>
                  ))
              }
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="screener-pagination">
            <button className="screener-page-btn" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>‹ Prev</button>
            <span className="screener-page-info">Page {page} of {totalPages}</span>
            <button className="screener-page-btn" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next ›</button>
          </div>
        )}
      </div>
    </div>
  )
}
