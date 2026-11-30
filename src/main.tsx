import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import VoiceAssistant from './voice/VoiceAssistant'
import LearnPage from './learn/LearnPage'
import MutualFundsPage from './funds/MutualFundsPage'
import PortfolioPage, { PortfolioPerformanceChart } from './portfolio/PortfolioPage'
import MarketPage from './market/MarketPage'
import MarketCategories from './market/MarketCategories'
import IpoPage from './market/IpoPage'
import StockScreenerPage from './screener/StockScreenerPage'
import IntradayStocksPage from './screener/IntradayStocksPage'
import BrokerWorkspace from './broker/BrokerWorkspace'
import AlgorithmsPage from './algorithms/AlgorithmsPage'
import RelianceStockPage from './market/RelianceStockPage'
import {
  Activity, ArrowUpRight, AudioLines, Bell, ChevronDown,
  CircleDollarSign, Command, Gem, Globe2, GraduationCap, LayoutGrid, LineChart,
  LogOut, Mic, MoreHorizontal, Search, ShieldCheck, Sparkles, TrendingUp,
  Wallet, X, BarChart2, Hash, MessageSquare, ArrowLeft
} from 'lucide-react'
import { getLanguageOption, getMostFrequentLanguage, loadVoiceProfile, normalizeLanguageCode } from './voice/languages'
import './styles.css'
import tradeflowLogo from './assets/tradeflow-logo-transparent.svg'

const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
if (favicon) favicon.href = tradeflowLogo

const DEMO_CREDENTIALS = { email: 'demo@tradeflow.in', password: 'Demo1234!' }
const DEMO_SESSION_KEY = 'tradeflow-demo-session'

type Market = { name: string; value: string; delta: string; positive?: boolean }
type LiveMarketQuote = { symbol: string; price: number; change_percent: number | null }
type AppNotification = { id: string; type: string; message: string; read_at: string | null; created_at: string }

const markets: Market[] = [
  { name: 'NIFTY 50', value: '25,607.20', delta: '1.07%' },
  { name: 'SENSEX', value: '83,482.17', delta: '0.62%', positive: true },
  { name: 'BANK NIFTY', value: '58,122.30', delta: '0.44%', positive: true },
  { name: 'GOLD / 10g', value: '₹72,890', delta: '1.48%', positive: true },
]
const API = import.meta.env.VITE_API_URL || (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://localhost:8000' : '')

const holdings = [
  { name: 'HDFC Bank', symbol: 'HDFCBANK', amount: '₹48,240', return: '+8.46%', positive: true, color: '#6aa9ff' },
  { name: 'Reliance Industries', symbol: 'RELIANCE', amount: '₹34,820', return: '+4.28%', positive: true, color: '#b47aff' },
  { name: 'Infosys', symbol: 'INFY', amount: '₹22,640', return: '-1.34%', positive: false, color: '#ffb454' },
]

const menuGroups = [
  { title: 'Trade smarter', items: [
    { label: 'Stocks', icon: CircleDollarSign, tone: 'blue' },
    { label: 'Mutual funds', icon: Sparkles, tone: 'purple' },
    { label: 'ETFs', icon: LineChart, tone: 'teal' },
  ] },
    { title: 'Tools of the trade', items: [
    { label: 'Screener', icon: LayoutGrid, tone: 'orange' },
      { label: 'Algorithms', icon: LineChart, tone: 'green' },
    { label: 'Portfolio', icon: Wallet, tone: 'blue' },
    { label: 'Learn', icon: GraduationCap, tone: 'teal' },
    { label: 'Alerts', icon: Bell, tone: 'green' },
    { label: 'Broker workspace', icon: ShieldCheck, tone: 'orange' },
  ] },
]

function Logo({ onClick }: { onClick: () => void }) {
  return <a href="/" className="logo logo-button" aria-label="TradeFlow home" onClick={onClick}><img className="logo-image" src={tradeflowLogo} alt="TradeFlow" /></a>
}

function MarketTicker() {
  const [quotes, setQuotes] = useState<LiveMarketQuote[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    fetch(`${API}/api/market/live`)
      .then(response => {
        if (!response.ok) throw new Error('Market data unavailable')
        return response.json() as Promise<{ quotes?: LiveMarketQuote[] }>
      })
      .then(payload => {
        if (active) setQuotes(payload.quotes ?? [])
      })
      .catch(() => {
        if (active) setQuotes([])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const items = [...quotes, ...quotes]
  return <div className="ticker" aria-label="Market ticker"><div className="ticker-track">{items.length ? items.map((quote, i) => {
    const positive = (quote.change_percent ?? 0) >= 0
    return <span className="ticker-item" key={`${quote.symbol}-${i}`}><b>{quote.symbol}</b><strong>₹{quote.price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong><em className={positive ? 'up' : 'down'}>{positive ? '▲' : '▼'} {quote.change_percent == null ? '—' : `${Math.abs(quote.change_percent).toFixed(2)}%`}</em></span>
  }) : <span className="ticker-item"><b>Market data</b><strong>{loading ? 'Loading live quotes…' : 'Unavailable'}</strong></span>}</div></div>
}

function MarketCard({ market }: { market: Market }) {
  return <div className="market-card"><div className="market-card-top"><span>{market.name}</span><span className="market-dot" /></div><strong>{market.value}</strong><em className={market.positive ? 'up' : 'down'}>{market.positive ? '▲' : '▼'} {market.delta}</em></div>
}

function NotificationsMenu({ isDemoLoggedIn, onOpenPortfolio, onLogin }: {
  isDemoLoggedIn: boolean
  onOpenPortfolio: () => void
  onLogin: () => void
}) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[]>([])
  const ref = useRef<HTMLDivElement>(null)
  const seenApprovals = useRef<Set<string>>(new Set())

  function getCsrf() {
    return document.cookie.split('; ').find(c => c.startsWith('tradeflow_csrf='))?.split('=').slice(1).join('=') || ''
  }

  async function fetchNotifications() {
    if (!isDemoLoggedIn) return
    try {
      const res = await fetch(`${API}/api/notifications`, { credentials: 'include' })
      if (!res.ok) return
      const data = await res.json() as AppNotification[]
      let hasNewApproval = false
      for (const n of data) {
        if (n.type === 'BROKER_APPROVAL' && !seenApprovals.current.has(n.id)) {
          if (seenApprovals.current.size > 0) hasNewApproval = true
          seenApprovals.current.add(n.id)
        }
      }
      if (hasNewApproval) {
        window.dispatchEvent(new CustomEvent('portfolio:voice-updated'))
      }
      setItems(data)
    } catch { /* ignore polling errors */ }
  }

  useEffect(() => {
    if (!isDemoLoggedIn) { setItems([]); seenApprovals.current.clear(); return }
    void fetchNotifications()
    const id = window.setInterval(() => { void fetchNotifications() }, 30000)
    return () => window.clearInterval(id)
  }, [isDemoLoggedIn])

  useEffect(() => {
    if (!open) return
    void fetchNotifications()
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  async function markRead(notif: AppNotification) {
    if (!notif.read_at) {
      try {
        await fetch(`${API}/api/notifications/${notif.id}/read`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-CSRF-Token': getCsrf() },
        })
        setItems(prev => prev.map(n => n.id === notif.id ? { ...n, read_at: new Date().toISOString() } : n))
      } catch { /* ignore */ }
    }
    if (notif.type === 'BROKER_APPROVAL') {
      setOpen(false)
      window.dispatchEvent(new CustomEvent('portfolio:voice-updated'))
      onOpenPortfolio()
    }
  }

  const unreadCount = items.filter(n => !n.read_at).length

  return (
    <div className="acct-menu-wrap" ref={ref}>
      <button
        className="notif-button"
        aria-label="Notifications"
        aria-expanded={open}
        onClick={() => isDemoLoggedIn ? setOpen(v => !v) : onLogin()}
      >
        <Bell size={18} />
        {unreadCount > 0 && <span className="notif-badge">{unreadCount}</span>}
      </button>
      {open && (
        <div className="acct-dropdown notif-dropdown" role="menu">
          <div className="notif-dropdown-head">
            <strong>Notifications</strong>
            <button type="button" className="notif-refresh-btn" onClick={() => void fetchNotifications()}>Refresh</button>
          </div>
          <div className="acct-dropdown-divider" />
          {items.length === 0 ? (
            <div className="notif-empty">No notifications yet.</div>
          ) : (
            <div className="notif-list">
              {items.slice(0, 12).map(n => (
                <button
                  key={n.id}
                  type="button"
                  className={`notif-item${n.read_at ? '' : ' notif-unread'}`}
                  onClick={() => void markRead(n)}
                >
                  <span className="notif-dot" />
                  <div>
                    <p>{n.message}</p>
                    <small>{new Date(n.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</small>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function VoiceButton({ onClick }: { onClick: () => void }) {
  return <button className="voice-button" onClick={onClick}><Mic size={19} strokeWidth={2.4} /><span>Ask TradeFlow</span><kbd>⌘ K</kbd></button>
}

function AccountMenu({ isDemoLoggedIn, onVoiceProfile, onLogout, onLogin }: {
  isDemoLoggedIn: boolean
  onVoiceProfile: () => void
  onLogout: () => void
  onLogin: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  if (!isDemoLoggedIn) {
    return (
      <button className="account-button" onClick={onLogin}>
        <span className="account-avatar">K</span>
        <span className="account-label">Sign up / Login</span>
        <ChevronDown size={15} />
      </button>
    )
  }

  return (
    <div className="acct-menu-wrap" ref={ref}>
      <button
        className="account-button account-button-demo"
        aria-label="Open demo account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        <span className="account-avatar" aria-hidden="true">D</span>
        <span className="account-label">Demo account</span>
        <ChevronDown size={15} className={open ? 'acct-chevron-open' : ''} />
      </button>
      {open && (
        <div className="acct-dropdown" role="menu">
          <div className="acct-dropdown-header">
            <span className="account-avatar acct-avatar-lg">D</span>
            <div>
              <strong>Demo User</strong>
              <small>demo@tradeflow.in</small>
            </div>
          </div>
          <div className="acct-dropdown-divider" />
          <button className="acct-dropdown-item" role="menuitem" onClick={() => { setOpen(false); onVoiceProfile() }}>
            <AudioLines size={16} />
            Voice profile
          </button>
          <div className="acct-dropdown-divider" />
          <button className="acct-dropdown-item acct-dropdown-logout" role="menuitem" onClick={() => { setOpen(false); onLogout() }}>
            <LogOut size={16} />
            Log out
          </button>
        </div>
      )}
    </div>
  )
}

function StocksMenu({ onIntraday, onIpo }: { onIntraday: () => void; onIpo: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div className="acct-menu-wrap" ref={ref}>
      <button className={`nav-link ${open ? 'selected' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <TrendingUp size={18} />Stocks<ChevronDown size={15} className={open ? 'acct-chevron-open' : ''} />
      </button>
      {open && (
        <div className="acct-dropdown stocks-dropdown" role="menu">
          <button className="acct-dropdown-item" role="menuitem" onClick={() => { setOpen(false); onIntraday() }}>
            <LineChart size={16} />Intraday
          </button>
          <div className="acct-dropdown-divider" />
          <button className="acct-dropdown-item" role="menuitem" onClick={() => { setOpen(false); onIpo() }}>
            <CircleDollarSign size={16} />IPO
          </button>
        </div>
      )}
    </div>
  )
}

function Nav({ onMenu, menuOpen, onVoice, onPortfolio, onMarkets, onScreener, onAlgorithms, onIntraday, onIpo, onBroker, onLearn, onMutualFunds, onHome, onVoiceProfile, onLogout, onLogin, isDemoLoggedIn }: {
  onMenu: () => void; menuOpen: boolean; onVoice: () => void; onPortfolio: () => void
  onMarkets: () => void; onScreener: () => void; onAlgorithms: () => void; onIntraday: () => void; onIpo: () => void; onBroker: () => void; onLearn: () => void; onMutualFunds: () => void; onHome: () => void; onVoiceProfile: () => void
  onLogout: () => void; onLogin: () => void; isDemoLoggedIn: boolean
}) {
  return <>
    <header className="nav-wrap">
      <div className="nav-inner">
        <Logo onClick={onHome} />
        <div className="search-box"><Search size={18} /><input aria-label="Search investments" placeholder="Search stocks, ETFs, mutual funds" /><kbd>/</kbd></div>
        <nav className="desktop-nav">
          <button className="nav-link active" onClick={onPortfolio}><Wallet size={18} />Portfolio</button>
          <StocksMenu onIntraday={onIntraday} onIpo={onIpo} />
          <button className="nav-link" onClick={onScreener}><LineChart size={18} />Screener</button>
          <button className="nav-link" onClick={onAlgorithms}><Activity size={18} />Algorithms</button>
          <button className="nav-link learn-nav-link" onClick={onLearn}><GraduationCap size={18} />Learn</button>
          <button className={`nav-link more-link ${menuOpen ? 'selected' : ''}`} onClick={onMenu}><MoreHorizontal size={19} />More<ChevronDown size={15} /></button>
        </nav>
        <div className="nav-actions">
          <VoiceButton onClick={onVoice} />
          <NotificationsMenu isDemoLoggedIn={isDemoLoggedIn} onOpenPortfolio={onPortfolio} onLogin={onLogin} />
          <AccountMenu isDemoLoggedIn={isDemoLoggedIn} onVoiceProfile={onVoiceProfile} onLogout={onLogout} onLogin={onLogin} />
        </div>
        <button className="mobile-menu-button" aria-label="Open menu" onClick={onMenu}><LayoutGrid size={21} /></button>
      </div>

    </header>
    {menuOpen && <MoreMenu onLearn={onLearn} onPortfolio={onPortfolio} onMarkets={onMarkets} onScreener={onScreener} onAlgorithms={onAlgorithms} onBroker={onBroker} onMutualFunds={onMutualFunds} onClose={onMenu} />}
  </>
}

function MoreMenu({ onLearn, onPortfolio, onMarkets, onScreener, onAlgorithms, onBroker, onMutualFunds, onClose }: { onLearn: () => void; onPortfolio: () => void; onMarkets: () => void; onScreener: () => void; onAlgorithms: () => void; onBroker: () => void; onMutualFunds: () => void; onClose: () => void }) {
  return <div className="more-menu"><div className="menu-heading">Explore TradeFlow <button type="button" className="menu-close-btn" onClick={onClose} aria-label="Close menu"><X size={17} /></button></div>{menuGroups.map(group => <div className="menu-group" key={group.title}><div className="menu-group-title">{group.title}</div><div className="menu-grid">{group.items.map(item => { const Icon = item.icon; return <button className="menu-tile" key={item.label} onClick={item.label === 'Learn' ? onLearn : item.label === 'Stocks' ? () => { onClose(); onMarkets() } : item.label === 'Screener' ? () => { onClose(); onScreener() } : item.label === 'Algorithms' ? () => { onClose(); onAlgorithms() } : item.label === 'Broker workspace' ? () => { onClose(); onBroker() } : item.label === 'Portfolio' ? () => { onClose(); onPortfolio() } : item.label === 'Mutual funds' ? () => { onClose(); onMutualFunds() } : undefined}><span className={`menu-icon ${item.tone}`}><Icon size={20} /></span><span>{item.label}</span></button> })}</div></div>)}</div>
}

const VOICE_COMMANDS = [
  '"Buy 2 shares of HDFC"',
  '"Show Nifty 50 today"',
  '"SIP ₹5000 in index fund"',
  '"Portfolio kitna hai?"',
  '"Reliance ka price kya hai?"',
  '"Set alert for Infosys"',
]

const MINI_HOLDINGS = [
  { symbol: 'HDFC', pct: '+8.4%', positive: true, bar: 84 },
  { symbol: 'RELIANCE', pct: '+4.3%', positive: true, bar: 55 },
  { symbol: 'INFY', pct: '-1.3%', positive: false, bar: 28 },
]

const MARKET_QUOTES = [
  { name: 'NIFTY 50', value: '25,607', delta: '+1.07%', positive: true },
  { name: 'SENSEX', value: '83,482', delta: '+0.62%', positive: true },
  { name: 'GOLD', value: '₹72,890', delta: '+1.48%', positive: true },
]

const SPARKLINE_PATH = 'M0 60 C10 55,18 48,28 44 S42 36,52 32 S68 42,78 35 S94 20,110 15 S128 8,140 4'

function HeroPortfolioCard() {
  const [hovered, setHovered] = useState(false)
  const [counter, setCounter] = useState(148560)

  useEffect(() => {
    const id = setInterval(() => {
      setCounter(prev => prev + Math.round((Math.random() - 0.4) * 60))
    }, 2200)
    return () => clearInterval(id)
  }, [])

  const formatted = counter.toLocaleString('en-IN')

  return (
    <div
      className={`float-card float-card-main fc-portfolio${hovered ? ' fc-hovered' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="float-card-label">
        <span className="mini-icon"><TrendingUp size={14} /></span>
        Portfolio value
        <span className="fc-live-dot" />
      </div>
      <strong className="fc-price">₹{formatted}</strong>
      <div className="gain-text">+11.08% <ArrowUpRight size={14} /></div>

      <div className="fc-chart-wrap">
        <svg viewBox="0 0 140 68" fill="none" preserveAspectRatio="none" className="fc-sparkline-svg">
          <defs>
            <linearGradient id="sparkGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5da8ff" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#5da8ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${SPARKLINE_PATH} L140 68 L0 68 Z`} fill="url(#sparkGrad)" />
          <path d={SPARKLINE_PATH} stroke="#5da8ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="140" cy="4" r="3.5" fill="#5da8ff">
            <animate attributeName="r" values="3.5;5;3.5" dur="1.8s" repeatCount="indefinite" />
            <animate attributeName="opacity" values="1;0.5;1" dur="1.8s" repeatCount="indefinite" />
          </circle>
        </svg>
      </div>

      <div className={`fc-holdings${hovered ? ' fc-holdings-visible' : ''}`}>
        {MINI_HOLDINGS.map(h => (
          <div className="fc-holding-row" key={h.symbol}>
            <span className="fc-holding-sym">{h.symbol}</span>
            <div className="fc-holding-bar-track">
              <div className="fc-holding-bar" style={{ width: `${h.bar}%`, background: h.positive ? '#18c875' : '#f23555' }} />
            </div>
            <span className={`fc-holding-pct ${h.positive ? 'up' : 'down'}`}>{h.pct}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function HeroMarketPulseCard() {
  const [activeIdx, setActiveIdx] = useState(0)

  useEffect(() => {
    const id = setInterval(() => setActiveIdx(i => (i + 1) % MARKET_QUOTES.length), 2800)
    return () => clearInterval(id)
  }, [])

  const q = MARKET_QUOTES[activeIdx]

  return (
    <div className="float-card float-card-small fc-market-pulse">
      <div className="fc-pulse-header">
        <span className="mini-icon fc-pulse-icon"><BarChart2 size={13} /></span>
        <span className="fc-pulse-label">Market pulse</span>
        <span className={`fc-pulse-badge ${q.positive ? 'up' : 'down'}`}>LIVE</span>
      </div>
      <div className="fc-pulse-quote" key={activeIdx}>
        <span className="fc-pulse-name">{q.name}</span>
        <span className="fc-pulse-value">{q.value}</span>
        <em className={`fc-pulse-delta ${q.positive ? 'up' : 'down'}`}>{q.delta}</em>
      </div>
      <div className="fc-candles">
        {[42,55,38,61,72,50,68,80,60,88].map((h, i) => (
          <div key={i} className="fc-candle" style={{ height: `${h}%`, background: i % 3 === 1 ? '#f23555' : '#18c875' }} />
        ))}
      </div>
      <div className="fc-pulse-dots">
        {MARKET_QUOTES.map((_, i) => (
          <span key={i} className={`fc-dot${i === activeIdx ? ' fc-dot-active' : ''}`} onClick={() => setActiveIdx(i)} />
        ))}
      </div>
    </div>
  )
}

function HeroVoiceCommandCard({ onClick }: { onClick: () => void }) {
  const [cmdIdx, setCmdIdx] = useState(0)
  const [animating, setAnimating] = useState(false)

  useEffect(() => {
    const id = setInterval(() => {
      setAnimating(true)
      setTimeout(() => {
        setCmdIdx(i => (i + 1) % VOICE_COMMANDS.length)
        setAnimating(false)
      }, 300)
    }, 2600)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="float-card float-card-voice fc-voice-card" onClick={onClick} role="button" tabIndex={0}>
      <span className="fc-mic-wrap">
        <span className="fc-mic-ring" />
        <span className="voice-orb"><Mic size={15} /></span>
      </span>
      <div className="fc-voice-content">
        <span className={`fc-voice-cmd${animating ? ' fc-cmd-out' : ' fc-cmd-in'}`}>{VOICE_COMMANDS[cmdIdx]}</span>
        <div className="fc-wave-row">
          {Array.from({ length: 12 }).map((_, i) => (
            <span key={i} className="fc-wave-bar" style={{ animationDelay: `${i * 0.07}s` }} />
          ))}
        </div>
      </div>
    </div>
  )
}

function Hero({ onVoice, onMarkets }: { onVoice: () => void; onMarkets: () => void }) {
  return <section className="hero-shell">
    <div className="hero-copy">
      <div className="eyebrow"><span className="eyebrow-dot" />India's calmest trading desk</div>
      <h1>Invest with clarity.<br /><span>Trade with your voice.</span></h1>
      <p>Real-time market signals, a living portfolio, and simple actions designed for Indian investors.</p>
      <div className="hero-actions">
        <button className="primary-button" onClick={onVoice}><Mic size={18} />Ask your first question</button>
        <button className="secondary-button" onClick={onMarkets}>Explore markets <ArrowUpRight size={17} /></button>
      </div>
    </div>
    <div className="hero-visual">
      <div className="orb orb-one" /><div className="orb orb-two" /><div className="hero-grid" />
      <HeroPortfolioCard />
      <HeroMarketPulseCard />
      <HeroVoiceCommandCard onClick={onVoice} />
      <div className="hero-glow" />
    </div>
  </section>
}
function MarketOverview() {
  return <section className="section-pad overview-section"><div className="section-heading"><div><span className="section-kicker">LIVE MARKET PULSE</span><h2>Everything moving, in one view.</h2></div><button className="text-button">Open market board <ArrowUpRight size={16} /></button></div><div className="market-grid">{markets.map(market => <MarketCard key={market.name} market={market} />)}<div className="mood-card"><div className="mood-gauge"><span /></div><div><span className="market-card-top">Market mood</span><strong>Balanced</strong><small>Momentum is building</small></div></div></div></section>
}

function PortfolioCard({ onView }: { onView: () => void }) {
  return <section className="section-pad portfolio-section"><div className="section-heading"><div><span className="section-kicker">YOUR PORTFOLIO</span><h2>A better view of your money.</h2></div><button className="text-button" onClick={onView}>View portfolio <ArrowUpRight size={16} /></button></div><div className="portfolio-grid"><PortfolioPerformanceChart /><div className="holdings-card"><div className="holdings-heading"><span>Top holdings</span><button aria-label="More holdings"><MoreHorizontal size={18} /></button></div>{holdings.map(item => <div className="holding-row" key={item.symbol}><span className="holding-logo" style={{ background: item.color }}>{item.symbol.slice(0, 1)}</span><div className="holding-name"><strong>{item.name}</strong><small>{item.symbol}</small></div><div className="holding-amount"><strong>{item.amount}</strong><em className={item.positive ? 'up' : 'down'}>{item.return}</em></div></div>)}<button className="full-width-button" onClick={onView}>See all holdings <ArrowUpRight size={15} /></button></div></div></section>
}

function DemoLoginDialog({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [email, setEmail] = useState(DEMO_CREDENTIALS.email)
  const [password, setPassword] = useState(DEMO_CREDENTIALS.password)
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    try {
      const response = await fetch(`${API}/api/auth/login`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { detail?: string }
        throw new Error(payload.detail || 'Those demo credentials don’t match. Please try again.')
      }
      onSuccess()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Login failed. Please try again.')
    }
  }

  return <div className="login-overlay" role="presentation">
    <section className="login-dialog" role="dialog" aria-modal="true" aria-labelledby="login-title">
      <button className="login-close" type="button" onClick={onClose} aria-label="Close sign in"><X size={19} /></button>
      <div className="login-brand-panel">
        <img className="login-brand-logo" src={tradeflowLogo} alt="TradeFlow" />
        <div className="login-brand-copy">
          <span className="login-brand-kicker">VOICE-FIRST INVESTING</span>
          <h1>Making Financial Markets Accessible Through Voice AI</h1>
        </div>
      </div>
      <div className="login-content">
        <span className="section-kicker">WELCOME TO TRADEFLOW</span>
        <h2 id="login-title">Sign in to your portfolio</h2>
        <form className="login-form" onSubmit={handleSubmit}>
          <label>Email address<input type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required /></label>
          <label>Password<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></label>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button className="primary-button" type="submit">Continue to portfolio <ArrowUpRight size={16} /></button>
        </form>
      </div>
    </section>
  </div>
}

function VoiceProfilePanel() {
  const voiceProfile = loadVoiceProfile()

  // ── Languages ──────────────────────────────────────────────────────────────
  const languagesSpoken = Object.entries(voiceProfile.languageCounts)
    .map(([code, count]) => ({ code: normalizeLanguageCode(code), count }))
    .filter((entry): entry is { code: string; count: number } => entry.code !== null && typeof entry.count === 'number' && entry.count > 0)
    .sort((a, b) => b.count - a.count)
  const primaryLanguage = getMostFrequentLanguage(voiceProfile)
  const secondaryLanguages = languagesSpoken.filter(l => l.code !== primaryLanguage)
  const totalVoiceInteractions = languagesSpoken.reduce((total, language) => total + language.count, 0)

  // ── Top words ──────────────────────────────────────────────────────────────
  const topWords = Object.entries(voiceProfile.wordCounts ?? {})
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10)
    .map(([word, count]) => ({ word, count }))
  const maxWordCount = topWords[0]?.count ?? 1

  // ── Most traded / queried symbols ──────────────────────────────────────────
  const topSymbols = Object.entries(voiceProfile.symbolCounts ?? {})
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8)
    .map(([symbol, count]) => ({ symbol, count }))
  const maxSymbolCount = topSymbols[0]?.count ?? 1

  return (
    <div className="voice-profile-content">
      {/* ── Summary stats ── */}
      <section className="voice-profile-stats" aria-label="Voice profile summary">
        <article className="voice-profile-stat voice-profile-primary">
          <span><Globe2 size={15} /> Primary language</span>
          <strong>{primaryLanguage ? getLanguageOption(primaryLanguage).name : 'Not detected yet'}</strong>
          <small>{primaryLanguage ? getLanguageOption(primaryLanguage).nativeName : 'Try a voice interaction to build your profile'}</small>
        </article>
        <article className="voice-profile-stat">
          <span>Secondary languages</span>
          <strong>{secondaryLanguages.length}</strong>
          <small>{secondaryLanguages.length === 1 ? 'additional language' : 'additional languages'}</small>
        </article>
        <article className="voice-profile-stat">
          <span>Voice interactions</span>
          <strong>{totalVoiceInteractions}</strong>
          <small>Recorded on this device</small>
        </article>
        <article className="voice-profile-stat">
          <span><Hash size={13} /> Unique words tracked</span>
          <strong>{Object.keys(voiceProfile.wordCounts ?? {}).length}</strong>
          <small>Across all queries</small>
        </article>
        <article className="voice-profile-stat">
          <span><BarChart2 size={13} /> Shares queried</span>
          <strong>{Object.keys(voiceProfile.symbolCounts ?? {}).length}</strong>
          <small>Stocks &amp; indices mentioned</small>
        </article>
        <article className="voice-profile-stat">
          <span><MessageSquare size={13} /> Most spoken word</span>
          <strong>{topWords[0]?.word ?? '—'}</strong>
          <small>{topWords[0] ? `${topWords[0].count}× mentioned` : 'No queries yet'}</small>
        </article>
      </section>

      {/* ── Most frequently queried shares ── */}
      <section className="portfolio-panel voice-language-panel">
        <div className="portfolio-panel-heading">
          <div>
            <h2><BarChart2 size={16} style={{ display:'inline', verticalAlign:'middle', marginRight:6 }} />Most queried shares</h2>
            <p>Stocks and indices you have asked about most by voice or text.</p>
          </div>
        </div>
        {topSymbols.length ? (
          <div className="vp-bar-list">
            {topSymbols.map(({ symbol, count }) => (
              <div className="vp-bar-row" key={symbol}>
                <span className="vp-bar-label">{symbol}</span>
                <div className="vp-bar-track">
                  <div className="vp-bar-fill vp-bar-blue" style={{ width: `${(count / maxSymbolCount) * 100}%` }} />
                </div>
                <span className="vp-bar-count">{count}×</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="voice-profile-empty">No stock symbols detected yet. Ask about shares like HDFC Bank or Reliance by voice and they will appear here.</p>
        )}
      </section>

      {/* ── Top words ── */}
      <section className="portfolio-panel voice-language-panel">
        <div className="portfolio-panel-heading">
          <div>
            <h2><MessageSquare size={16} style={{ display:'inline', verticalAlign:'middle', marginRight:6 }} />Most used words</h2>
            <p>Keywords from your voice and typed queries (stop words excluded).</p>
          </div>
        </div>
        {topWords.length ? (
          <div className="vp-word-cloud">
            {topWords.map(({ word, count }) => {
              const size = 11 + Math.round((count / maxWordCount) * 10)
              return (
                <span key={word} className="vp-word-chip" style={{ fontSize: size }}>
                  {word} <small>{count}</small>
                </span>
              )
            })}
          </div>
        ) : (
          <p className="voice-profile-empty">No queries recorded yet. Send a message in the assistant and your top words will appear here.</p>
        )}
      </section>

      {/* ── Languages breakdown ── */}
      <section className="portfolio-panel voice-language-panel">
        <div className="portfolio-panel-heading">
          <div><h2>Languages in your voice profile</h2><p>Counts update when you use voice input.</p></div>
        </div>
        {languagesSpoken.length ? (
          <div className="voice-language-list">
            {languagesSpoken.map(language => {
              const option = getLanguageOption(language.code)
              const isPrimary = language.code === primaryLanguage
              return (
                <div className="voice-language-row" key={language.code}>
                  <span>
                    <strong>{option.name}</strong>
                    <small>{option.nativeName}</small>
                  </span>
                  <span className={isPrimary ? 'voice-primary-badge' : ''}>
                    {language.count} {language.count === 1 ? 'interaction' : 'interactions'}
                    {isPrimary ? ' · Primary' : ''}
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="voice-profile-empty">No spoken languages have been recorded yet. Start a voice interaction and your profile will appear here.</p>
        )}
      </section>

      {/* ── Secondary languages ── */}
      {secondaryLanguages.length > 0 && (
        <section className="portfolio-panel voice-language-panel">
          <div className="portfolio-panel-heading">
            <div>
              <h2>Secondary languages</h2>
              <p>Other languages you have used in voice interactions.</p>
            </div>
          </div>
          <div className="vp-bar-list">
            {secondaryLanguages.map(({ code, count }) => {
              const option = getLanguageOption(code)
              return (
                <div className="vp-bar-row" key={code}>
                  <span className="vp-bar-label">{option.name} <small style={{ color: '#97a3b0' }}>{option.nativeName}</small></span>
                  <div className="vp-bar-track">
                    <div className="vp-bar-fill vp-bar-purple" style={{ width: `${(count / (languagesSpoken[0]?.count ?? 1)) * 100}%` }} />
                  </div>
                  <span className="vp-bar-count">{count}×</span>
                </div>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}

function VoiceProfilePage({ onBack }: { onBack: () => void }) {
  return (
    <div className="vpp-page">
      <div className="vpp-header">
        <button className="pf-back" onClick={onBack}><ArrowLeft size={16} /> Back</button>
        <div>
          <div className="pf-breadcrumb">Voice Profile</div>
          <div className="pf-last-updated">Built from your interactions on this device</div>
        </div>
      </div>
      <div className="vpp-body">
        <VoiceProfilePanel />
      </div>
    </div>
  )
}

function VoicePanel({ onClose, initialPrompt, isOpen, onNavigate, onPortfolioUpdate, demoPassword }: { onClose: () => void; initialPrompt?: string; isOpen: boolean; onNavigate?: (routeTarget: string) => void; onPortfolioUpdate?: () => void; demoPassword: string }) {
  return <VoiceAssistant onClose={onClose} initialPrompt={initialPrompt} isOpen={isOpen} onNavigate={onNavigate} onPortfolioUpdate={onPortfolioUpdate} demoPassword={demoPassword} />
}

function App() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [voicePrompt, setVoicePrompt] = useState('')
  const [portfolioOpen, setPortfolioOpen] = useState(false)
  const [voiceProfileOpen, setVoiceProfileOpen] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [isDemoLoggedIn, setIsDemoLoggedIn] = useState(() => localStorage.getItem(DEMO_SESSION_KEY) === 'active')
  const [learnOpen, setLearnOpen] = useState(false)
  const [mutualFundsOpen, setMutualFundsOpen] = useState(false)
  const [ipoOpen, setIpoOpen] = useState(false)
  const [marketMode, setMarketMode] = useState<'stocks' | 'screener' | 'intraday' | null>(null)
  const [brokerOpen, setBrokerOpen] = useState(false)
  const [algorithmsOpen, setAlgorithmsOpen] = useState(false)
  const [selectedFundSlug, setSelectedFundSlug] = useState<string | null>(null)
  const [activeNav, setActiveNav] = useState('Home')
  const [stockDetailSymbol, setStockDetailSymbol] = useState<string | null>(null)

  const showPortfolio = () => { setActiveNav('Portfolio'); setPortfolioOpen(true); setAlgorithmsOpen(false); setVoiceProfileOpen(false); setLearnOpen(false); setMutualFundsOpen(false); setIpoOpen(false); setMarketMode(null); setBrokerOpen(false); setStockDetailSymbol(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openPortfolio = () => {
    if (!isDemoLoggedIn) { setLoginOpen(true); return }
    showPortfolio()
  }
  const openBroker = () => { setActiveNav('Broker'); setBrokerOpen(true); setAlgorithmsOpen(false); setIpoOpen(false); setMarketMode(null); setPortfolioOpen(false); setVoiceProfileOpen(false); setLearnOpen(false); setMutualFundsOpen(false); setStockDetailSymbol(null); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openAlgorithms = () => { setActiveNav('Algorithms'); setAlgorithmsOpen(true); setBrokerOpen(false); setIpoOpen(false); setMarketMode(null); setPortfolioOpen(false); setVoiceProfileOpen(false); setLearnOpen(false); setMutualFundsOpen(false); setStockDetailSymbol(null); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openMarket = (mode: 'stocks' | 'screener') => { setActiveNav(mode === 'screener' ? 'Screener' : 'Markets'); setMarketMode(mode); setAlgorithmsOpen(false); setIpoOpen(false); setBrokerOpen(false); setPortfolioOpen(false); setVoiceProfileOpen(false); setLearnOpen(false); setMutualFundsOpen(false); setStockDetailSymbol(null); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openIntraday = () => { setActiveNav('Stocks'); setMarketMode('intraday'); setAlgorithmsOpen(false); setIpoOpen(false); setBrokerOpen(false); setPortfolioOpen(false); setVoiceProfileOpen(false); setLearnOpen(false); setMutualFundsOpen(false); setStockDetailSymbol(null); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openLearn = () => { setActiveNav('Learn'); setLearnOpen(true); setAlgorithmsOpen(false); setPortfolioOpen(false); setVoiceProfileOpen(false); setMutualFundsOpen(false); setIpoOpen(false); setMarketMode(null); setBrokerOpen(false); setStockDetailSymbol(null); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openMutualFunds = (slug: string | null = null) => { setActiveNav('Markets'); setMutualFundsOpen(true); setSelectedFundSlug(slug); setAlgorithmsOpen(false); setLearnOpen(false); setPortfolioOpen(false); setVoiceProfileOpen(false); setIpoOpen(false); setMarketMode(null); setBrokerOpen(false); setStockDetailSymbol(null); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openIpo = () => { setActiveNav('Stocks'); setIpoOpen(true); setMutualFundsOpen(false); setSelectedFundSlug(null); setAlgorithmsOpen(false); setLearnOpen(false); setPortfolioOpen(false); setVoiceProfileOpen(false); setMarketMode(null); setBrokerOpen(false); setStockDetailSymbol(null); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openHome = () => { setActiveNav('Home'); setPortfolioOpen(false); setAlgorithmsOpen(false); setVoiceProfileOpen(false); setLearnOpen(false); setMutualFundsOpen(false); setIpoOpen(false); setMarketMode(null); setBrokerOpen(false); setSelectedFundSlug(null); setStockDetailSymbol(null); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openVoiceProfile = () => { setActiveNav('Home'); setVoiceProfileOpen(true); setAlgorithmsOpen(false); setPortfolioOpen(false); setLearnOpen(false); setMutualFundsOpen(false); setIpoOpen(false); setBrokerOpen(false); setSelectedFundSlug(null); setStockDetailSymbol(null); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openStockDetail = (symbol: string) => {
    setActiveNav('Stocks')
    setStockDetailSymbol(symbol.toUpperCase())
    setAlgorithmsOpen(false); setPortfolioOpen(false); setVoiceProfileOpen(false); setLearnOpen(false); setMutualFundsOpen(false); setIpoOpen(false); setMarketMode(null); setBrokerOpen(false); setSelectedFundSlug(null); setMenuOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const handleAskVoice = (prompt = '') => { setVoicePrompt(prompt); setVoiceOpen(true) }
  const handleAiNavigate = (routeTarget: string) => {
    if (routeTarget.startsWith('/mutual-funds/')) {
      const slug = routeTarget.replace('/mutual-funds/', '').trim()
      openMutualFunds(slug || null)
      return
    }
    if (routeTarget === '/mutual-funds') { openMutualFunds(null); return }
    if (routeTarget === '/markets') { openMarket('stocks'); return }
    if (routeTarget === '/screener') { openMarket('screener'); return }
    if (routeTarget === '/broker') { openBroker(); return }
    if (routeTarget === '/algorithms') { openAlgorithms(); return }
    if (routeTarget === '/portfolio') { showPortfolio(); return }
    if (routeTarget === '/learn') { openLearn(); return }
    if (routeTarget === '/voice-profile') { openVoiceProfile(); return }
    if (routeTarget === '/home' || routeTarget === '/') { openHome() }
    if (routeTarget.startsWith('/stock/')) { openStockDetail(routeTarget.replace('/stock/', '')); return }
  }
  // Called by VoiceAssistant when AI mutates the demo portfolio
  const handlePortfolioVoiceUpdate = () => {
    // Dispatch a custom event so PortfolioPage can re-fetch the voice summary
    window.dispatchEvent(new CustomEvent('portfolio:voice-updated'))
  }
  const handleDemoLogin = () => {
    localStorage.setItem(DEMO_SESSION_KEY, 'active')
    setIsDemoLoggedIn(true)
    setLoginOpen(false)
    showPortfolio()
  }
  const handleLogout = () => {
    localStorage.removeItem(DEMO_SESSION_KEY)
    setIsDemoLoggedIn(false)
    openHome()
  }

  return <div className="app-shell">
    <MarketTicker />
    <Nav menuOpen={menuOpen} onMenu={() => setMenuOpen(value => !value)} onVoice={() => handleAskVoice()} onPortfolio={openPortfolio} onMarkets={() => openMarket('stocks')} onScreener={() => openMarket('screener')} onAlgorithms={openAlgorithms} onIntraday={openIntraday} onIpo={openIpo} onBroker={openBroker} onLearn={openLearn} onMutualFunds={() => openMutualFunds(null)} onHome={openHome} isDemoLoggedIn={isDemoLoggedIn} onVoiceProfile={openVoiceProfile} onLogout={handleLogout} onLogin={() => setLoginOpen(true)} />
    <main>
      {stockDetailSymbol === 'RELIANCE'
        ? <RelianceStockPage onBack={openHome} onVoiceBuy={() => handleAskVoice('Buy 5 shares of Reliance')} />
        : algorithmsOpen
        ? <AlgorithmsPage onAskVoice={handleAskVoice} onLogin={() => setLoginOpen(true)} />
        : learnOpen
        ? <LearnPage onAskVoice={handleAskVoice} onBackHome={openHome} />
        : mutualFundsOpen
        ? <MutualFundsPage selectedSlug={selectedFundSlug} onSelectFund={setSelectedFundSlug} onBackHome={openHome} onAskVoice={handleAskVoice} />
        : ipoOpen
        ? <IpoPage onBack={() => openMarket('stocks')} />
        : marketMode === 'screener'
        ? <StockScreenerPage onBack={openHome} />
        : marketMode === 'intraday'
        ? <IntradayStocksPage />
        : marketMode
        ? <MarketPage mode={marketMode} onBackHome={openHome} />
        : brokerOpen
        ? <BrokerWorkspace onBackHome={openHome} />
        : voiceProfileOpen
        ? <VoiceProfilePage onBack={openHome} />
        : portfolioOpen
        ? <PortfolioPage onBack={openHome} />
        : <>
            <Hero onVoice={() => handleAskVoice()} onMarkets={() => openMarket('stocks')} />
            <div className="welcome-strip">
              <div className="welcome-message"><strong>Your market day starts here.</strong></div>
              <div className="quick-actions">
                <button><Mic size={16} /> Voice search</button>
                <button onClick={openPortfolio}><Wallet size={16} /> View demo portfolio</button>
                <button onClick={openLearn}><GraduationCap size={16} /> Learn investing</button>
              </div>

            </div>

            <MarketCategories onStocks={() => openMarket('stocks')} onLearn={openLearn} onIpo={openIpo} />
            <MarketOverview />
            <PortfolioCard onView={openPortfolio} />
            <section className="cta-section">
              <div><span className="section-kicker">TRADEFLOW FOR INDIA</span><h2>Make every move feel considered.</h2><p>One calm place for your watchlist, your wealth, and the next smart action.</p></div>
              <button className="primary-button" onClick={() => handleAskVoice()}><Mic size={18} /> Start with your voice</button>
            </section>
          </>
      }
    </main>
    <footer><Logo onClick={openHome} /><span>© 2026 TradeFlow. Built for thoughtful investors.</span><div><button>Privacy</button><button>Help center</button></div></footer>
    <div className="mobile-bottom-nav">
      {(['Home', 'Markets', 'Portfolio', 'Algorithms', 'Learn'] as const).map((item, index) =>
        <button
          className={activeNav === item ? 'active' : ''}
          onClick={() => item === 'Portfolio' ? openPortfolio() : item === 'Home' ? openHome() : item === 'Markets' ? openMarket('stocks') : item === 'Learn' ? openLearn() : item === 'Algorithms' ? openAlgorithms() : setActiveNav(item)}
          key={item}
        >
          {index === 0 ? <Command size={20} /> : index === 1 ? <TrendingUp size={20} /> : index === 2 ? <Wallet size={20} /> : index === 3 ? <Activity size={20} /> : <GraduationCap size={20} />}
          <span>{item}</span>
        </button>
      )}
    </div>
    <VoicePanel isOpen={voiceOpen} onClose={() => setVoiceOpen(false)} initialPrompt={voicePrompt} onNavigate={handleAiNavigate} onPortfolioUpdate={handlePortfolioVoiceUpdate} demoPassword={DEMO_CREDENTIALS.password} />
    {loginOpen && <DemoLoginDialog onClose={() => setLoginOpen(false)} onSuccess={handleDemoLogin} />}
  </div>
}

export default App

createRoot(document.getElementById('root')!).render(<App />)
