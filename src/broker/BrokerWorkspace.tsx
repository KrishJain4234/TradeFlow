import { useState } from 'react'
import { Check, LogIn, RefreshCw, ShieldCheck, Users, X } from 'lucide-react'
import './broker.css'

type Request = { order_id: string; client_name: string; symbol: string; side: string; quantity: number; indicative_price: string; estimated_total: string; status: string; created_at: string }
type Client = { id: string; name: string; email: string }
const API = import.meta.env.VITE_API_URL || (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://localhost:8000' : '')

export default function BrokerWorkspace({ onBackHome }: { onBackHome: () => void }) {
  const [loggedIn, setLoggedIn] = useState(false)
  const [csrf, setCsrf] = useState('')
  const [clients, setClients] = useState<Client[]>([])
  const [requests, setRequests] = useState<Request[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function loadWorkspace(token = csrf) {
    const headers = token ? { 'X-CSRF-Token': token } : undefined
    const [clientResponse, requestResponse] = await Promise.all([fetch(`${API}/api/broker/clients`, { credentials: 'include', headers }), fetch(`${API}/api/broker/requests`, { credentials: 'include', headers })])
    if (!clientResponse.ok || !requestResponse.ok) throw new Error('Broker workspace access was denied.')
    setClients(await clientResponse.json()); setRequests(await requestResponse.json()); setLoggedIn(true)
  }

  async function login() {
    setLoading(true); setError('')
    try {
      const response = await fetch(`${API}/api/broker/auth/login`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'broker@tradeflow.in', password: 'Broker1234!' }) })
      if (!response.ok) throw new Error('Demo broker login failed.')
      const user = await response.json(); setCsrf(user.csrf_token || ''); await loadWorkspace(user.csrf_token || '')
    } catch (err) { setError(err instanceof Error ? err.message : 'Broker login failed.') } finally { setLoading(false) }
  }

  async function decide(id: string, action: 'approve' | 'reject') {
    setLoading(true); setError('')
    try {
      const response = await fetch(`${API}/api/broker/requests/${id}/${action}`, { method: 'POST', credentials: 'include', headers: { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' }, body: action === 'reject' ? JSON.stringify({ reason: 'Rejected in demo broker workspace' }) : undefined })
      if (!response.ok) throw new Error('The broker decision could not be completed.')
      await loadWorkspace()
    } catch (err) { setError(err instanceof Error ? err.message : 'Decision failed.') } finally { setLoading(false) }
  }

  if (!loggedIn) return <section className="broker-page broker-login"><div className="broker-login-card"><span className="section-kicker">TRADEFLOW BROKER WORKSPACE</span><h1>Demo broker console</h1><p>Sign in through the separate broker role to review linked client requests and simulated trade approvals.</p><div className="broker-login-actions"><button className="broker-primary" onClick={() => void login()} disabled={loading}><LogIn size={16} /> {loading ? 'Signing in…' : 'Login as demo broker'}</button><button className="broker-back" onClick={onBackHome}>Back to TradeFlow</button></div>{error && <p className="broker-error">{error}</p>}</div></section>

  const pending = requests.filter(request => request.status === 'PENDING_APPROVAL')
  return <section className="broker-page"><div className="broker-header"><div><span className="section-kicker">AUTHENTICATED BROKER WORKSPACE</span><h1>Client requests and approvals</h1><p>Demo account · broker@tradeflow.in · simulated actions only</p></div><button className="broker-refresh" onClick={() => void loadWorkspace()} disabled={loading}><RefreshCw size={15} /> Refresh</button></div><div className="broker-stats"><article><Users size={18} /><strong>{clients.length}</strong><span>Connected clients</span></article><article><ShieldCheck size={18} /><strong>{pending.length}</strong><span>Pending approvals</span></article><article><strong>{requests.length}</strong><span>Request history</span></article></div><div className="broker-section"><h2>Approval queue</h2>{requests.length === 0 ? <p className="broker-empty">No client requests are waiting.</p> : <div className="broker-requests">{requests.map(request => <article className="broker-request" key={request.order_id}><div><strong>{request.side} {request.quantity} · {request.symbol}</strong><span>{request.client_name} · ₹{Number(request.estimated_total).toLocaleString('en-IN')}</span></div><b className={`broker-status ${request.status.toLowerCase()}`}>{request.status.replaceAll('_', ' ')}</b>{request.status === 'PENDING_APPROVAL' && <div className="broker-actions"><button onClick={() => void decide(request.order_id, 'approve')}><Check size={14} /> Approve</button><button onClick={() => void decide(request.order_id, 'reject')}><X size={14} /> Reject</button></div>}</article>)}</div>}</div>{error && <p className="broker-error">{error}</p>}<button className="broker-back" onClick={onBackHome}>Back to TradeFlow</button></section>
}
