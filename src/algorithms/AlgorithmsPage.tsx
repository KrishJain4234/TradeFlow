import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Activity, Check, Code2, Mic, Pause, Play, Plus, RefreshCw, Trash2, Volume2, X } from 'lucide-react'
import './algorithms.css'

const API = import.meta.env.VITE_API_URL || (typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:8000' : '')
type Algorithm = { id: string; symbol: string; side: 'BUY' | 'SELL'; quantity: number; trigger_condition: 'PRICE_ABOVE' | 'PRICE_BELOW'; trigger_price: number; stop_loss_price?: number | null; take_profit_price?: number | null; status: string; entry_order_id?: string | null; exit_order_id?: string | null; created_at: string }
type Order = { order_id: string; version: number; payload_hash: string; symbol: string; side: string; quantity: number; order_type: string; estimated_total: number; status: string; expires_at: string }
const emptyOrder = { symbol: '', side: 'BUY' as 'BUY' | 'SELL', quantity: '1', condition: 'PRICE_ABOVE' as 'PRICE_ABOVE' | 'PRICE_BELOW', trigger: '', stopLoss: '', takeProfit: '' }

function csrfToken() { return document.cookie.split('; ').find(item => item.startsWith('tradeflow_csrf='))?.split('=').slice(1).join('=') || '' }

export default function AlgorithmsPage({ onAskVoice, onLogin }: { onAskVoice: (prompt?: string) => void; onLogin: () => void }) {
  const [algorithms, setAlgorithms] = useState<Algorithm[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [form, setForm] = useState(emptyOrder)
  const [python, setPython] = useState('if price("RELIANCE") >= 3000:\n    place_order("BUY", quantity=2, stop_loss=2800, take_profit=3500)')
  const [strategyCode, setStrategyCode] = useState('')
  const [mode, setMode] = useState<'form' | 'python'>('form')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [signedOut, setSignedOut] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      const [algorithmResponse, orderResponse] = await Promise.all([
        fetch(`${API}/api/rules/algorithms`, { credentials: 'include' }),
        fetch(`${API}/api/orders`, { credentials: 'include' }),
      ])
      if (algorithmResponse.status === 401 || orderResponse.status === 401) { setSignedOut(true); return }
      if (!algorithmResponse.ok || !orderResponse.ok) throw new Error('Could not load your algorithms and orders.')
      setAlgorithms(await algorithmResponse.json() as Algorithm[])
      setOrders(await orderResponse.json() as Order[])
      setSignedOut(false)
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load algorithms.') }
  }, [])

  useEffect(() => {
    void load()
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 10000)
    return () => window.clearInterval(interval)
  }, [load])

  function editForm(next: typeof form) { setForm(next); setStrategyCode('') }

  function parsePython() {
    const condition = python.match(/^\s*if\s+price\(["']([A-Za-z0-9.-]{1,20})["']\)\s*(>=|<=|>|<)\s*(\d+(?:\.\d+)?)\s*:/m)
    const order = python.match(/place_order\(\s*["'](BUY|SELL)["']\s*,\s*quantity\s*=\s*(\d+)(?:\s*,\s*stop_loss\s*=\s*(\d+(?:\.\d+)?))?(?:\s*,\s*take_profit\s*=\s*(\d+(?:\.\d+)?))?\s*\)/i)
    if (!condition || !order) { setError('Use the shown if price(...) condition and place_order(...) format.'); return }
    setForm({ symbol: condition[1].toUpperCase(), side: order[1].toUpperCase() as 'BUY' | 'SELL', quantity: order[2], condition: condition[2] === '>=' || condition[2] === '>' ? 'PRICE_ABOVE' : 'PRICE_BELOW', trigger: condition[3], stopLoss: order[3] || '', takeProfit: order[4] || '' })
    setStrategyCode(python)
    setError(''); setNotice('Condition parsed. Review the order details in Rule builder before creating it.')
    setMode('form')
  }

  async function createAlgorithm(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    const symbol = form.symbol.trim().toUpperCase()
    const trigger = Number(form.trigger)
    const quantity = Number(form.quantity)
    if (!/^[A-Z0-9.-]{1,20}$/.test(symbol) || !Number.isFinite(trigger) || trigger <= 0 || !Number.isInteger(quantity) || quantity <= 0) { setError('Enter a valid symbol, quantity, and trigger price.'); return }
    const stopLoss = form.stopLoss ? Number(form.stopLoss) : null
    const takeProfit = form.takeProfit ? Number(form.takeProfit) : null
    if (form.side === 'BUY' && ((stopLoss !== null && (!Number.isFinite(stopLoss) || stopLoss <= 0 || stopLoss >= trigger)) || (takeProfit !== null && (!Number.isFinite(takeProfit) || takeProfit <= trigger)))) { setError('For a BUY, stop loss must be below the trigger and take profit must be above it.'); return }
    if (form.side === 'SELL' && ((stopLoss !== null && (!Number.isFinite(stopLoss) || stopLoss <= trigger)) || (takeProfit !== null && (!Number.isFinite(takeProfit) || takeProfit >= trigger)))) { setError('For a SELL, stop loss must be above the trigger and take profit must be below it.'); return }
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch(`${API}/api/rules/algorithms`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() }, body: JSON.stringify({ symbol, side: form.side, quantity, trigger_condition: form.condition, trigger_price: trigger, stop_loss_price: stopLoss, take_profit_price: takeProfit, strategy_code: strategyCode || null }) })
      const payload = await response.json().catch(() => ({})) as { detail?: string } & Algorithm
      if (response.status === 401) { setSignedOut(true); throw new Error('Sign in to create an algorithm.') }
      if (!response.ok) throw new Error(payload.detail || 'Could not create the algorithm.')
      setForm(emptyOrder); setStrategyCode(''); setNotice(`${form.side} ${quantity} ${symbol} algorithm created. It will create an order when the trigger is reached.`); await load()
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create the algorithm.') }
    finally { setBusy(false) }
  }

  async function changeAlgorithm(algorithm: Algorithm, action: 'pause' | 'delete') {
    setBusy(true); setError('')
    try {
      const response = await fetch(`${API}/api/rules/algorithms/${algorithm.id}${action === 'pause' ? '/pause' : ''}`, { method: action === 'pause' ? 'POST' : 'DELETE', credentials: 'include', headers: { 'X-CSRF-Token': csrfToken() } })
      const payload = action === 'pause' ? await response.json().catch(() => ({})) as Algorithm : null
      if (!response.ok) { const data = await response.json().catch(() => ({})) as { detail?: string }; throw new Error(data.detail || 'Could not update this algorithm.') }
      setAlgorithms(current => action === 'delete' ? current.filter(item => item.id !== algorithm.id) : current.map(item => item.id === algorithm.id ? payload! : item))
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update the algorithm.') }
    finally { setBusy(false) }
  }

  async function decideOrder(order: Order, action: 'approve' | 'reject') {
    const verb = action === 'approve' ? 'Approve and execute' : 'Reject'
    if (!window.confirm(`${verb} ${order.side} ${order.quantity} ${order.symbol} for approximately ₹${Number(order.estimated_total).toLocaleString('en-IN')}?`)) return
    setBusy(true); setError('')
    try {
      const response = await fetch(`${API}/api/orders/${order.order_id}/${action}`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken(), ...(action === 'approve' ? { 'Idempotency-Key': crypto.randomUUID() } : {}) },
        body: JSON.stringify(action === 'approve' ? { version: order.version, payload_hash: order.payload_hash, method: 'UI' } : { reason: 'Rejected from algorithm review' }),
      })
      const payload = await response.json().catch(() => ({})) as { detail?: string }
      if (!response.ok) throw new Error(payload.detail || 'Could not update the order.')
      setNotice(action === 'approve' ? 'Order approved. Its fill is reflected in your portfolio.' : 'Order rejected.')
      await load()
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update the order.') }
    finally { setBusy(false) }
  }

  const orderFor = (orderId?: string | null) => orders.find(order => order.order_id === orderId)
  const orderNeedsApproval = (orderId?: string | null) => { const order = orderFor(orderId); return order?.status === 'PENDING_APPROVAL' ? order : undefined }

  return <section className="algo-page">
    <header className="algo-header"><div><span className="section-kicker">TRADEFLOW AUTOMATIONS</span><h1>Algorithms &amp; conditional orders</h1><p>Set an entry trigger, quantity, stop loss, and take profit. Create it by voice, form, or executable Python strategy.</p></div><span className="algo-live-tag"><Activity size={15} /> Simulated orders</span></header>
    <div className="algo-info"><span><Volume2 size={17} /></span><p><strong>Triggers execute simulated orders automatically.</strong> A successful fill updates cash, holdings, and the ledger. BUY and SELL algorithms can monitor stop loss and take profit, then submit the matching exit order. If a fill cannot complete, the order will appear here for review.</p></div>
    {signedOut && <div className="algo-signin"><p>Sign in to create algorithms and manage orders.</p><button onClick={onLogin}>Sign in</button></div>}
    <div className="algo-layout">
      <section className="algo-builder"><div className="algo-tabs"><button className={mode === 'form' ? 'active' : ''} onClick={() => setMode('form')}><Plus size={15} /> Rule builder</button><button className={mode === 'python' ? 'active' : ''} onClick={() => setMode('python')}><Code2 size={15} /> Python strategy</button></div>
        {mode === 'form' ? <>
          <button className="algo-voice" type="button" onClick={() => onAskVoice()}><Mic size={17} /> Ask TradeFlow</button>
          <form className="algo-form" onSubmit={createAlgorithm}>
            <div className="algo-form-row">
              <label>Action<select value={form.side} onChange={event => editForm({ ...form, side: event.target.value as 'BUY' | 'SELL' })}><option>BUY</option><option>SELL</option></select></label>
              <label>Quantity<input type="number" min="1" step="1" value={form.quantity} onChange={event => editForm({ ...form, quantity: event.target.value })} required /></label>
            </div>
            <label>Stock symbol<input value={form.symbol} onChange={event => editForm({ ...form, symbol: event.target.value })} placeholder="e.g. RELIANCE" required /></label>
            <div className="algo-form-row">
              <label>Trigger<select value={form.condition} onChange={event => editForm({ ...form, condition: event.target.value as Algorithm['trigger_condition'] })}><option value="PRICE_ABOVE">At or above</option><option value="PRICE_BELOW">At or below</option></select></label>
              <label>Trigger price (₹)<input type="number" min="0.01" step="0.01" value={form.trigger} onChange={event => editForm({ ...form, trigger: event.target.value })} required /></label>
            </div>
            <div className="algo-form-row">
              <label>Stop loss (₹)<input type="number" min="0.01" step="0.01" value={form.stopLoss} onChange={event => editForm({ ...form, stopLoss: event.target.value })} placeholder={form.side === 'BUY' ? 'Below entry for BUY' : 'Above entry for SELL'} /></label>
              <label>Take profit (₹)<input type="number" min="0.01" step="0.01" value={form.takeProfit} onChange={event => editForm({ ...form, takeProfit: event.target.value })} placeholder={form.side === 'BUY' ? 'Above entry for BUY' : 'Below entry for SELL'} /></label>
            </div>
            <button className="algo-save" disabled={busy || signedOut}>{busy ? 'Creating…' : 'Create algorithm'}</button>
          </form>
        </> : <div className="algo-code"><p>This Python strategy is interpreted by TradeFlow each time prices are checked. Only <code>if price("SYMBOL") &gt;= 3000:</code> and <code>place_order("BUY", quantity=2, stop_loss=2800, take_profit=3500)</code> are allowed; imports and arbitrary Python are blocked.</p><textarea aria-label="Python strategy code" spellCheck={false} value={python} onChange={event => { setPython(event.target.value); setStrategyCode('') }} /><button className="algo-save" onClick={parsePython}>Check and review</button></div>}
        {notice && <p className="algo-notice" role="status">{notice}</p>}{error && <p className="algo-error" role="alert">{error}</p>}
      </section>
      <section className="algo-rules"><div className="algo-rules-heading"><div><h2>Your algorithms</h2><p>{algorithms.length} saved</p></div><button aria-label="Refresh algorithms and orders" onClick={() => void load()}><RefreshCw size={16} /></button></div>
        {!algorithms.length ? <div className="algo-empty"><Activity size={24} /><strong>No algorithms yet</strong><span>Create a trigger to get started.</span></div> : <div className="algo-rule-list">{algorithms.map(algorithm => {
          const entryApproval = orderNeedsApproval(algorithm.entry_order_id)
          const exitApproval = orderNeedsApproval(algorithm.exit_order_id)
          return <article className="algo-rule algo-order-rule" key={algorithm.id}><div className="algo-rule-symbol"><span>{algorithm.side === 'BUY' ? 'B' : 'S'}</span><div><strong>{algorithm.side} {algorithm.quantity} · {algorithm.symbol}</strong><small>{algorithm.trigger_condition === 'PRICE_ABOVE' ? 'Above' : 'Below'} ₹{Number(algorithm.trigger_price).toLocaleString('en-IN')} {algorithm.stop_loss_price ? `· SL ₹${Number(algorithm.stop_loss_price).toLocaleString('en-IN')}` : ''} {algorithm.take_profit_price ? `· TP ₹${Number(algorithm.take_profit_price).toLocaleString('en-IN')}` : ''}</small></div></div><span className={`algo-status ${algorithm.status.toLowerCase()}`}>{algorithm.status.replaceAll('_', ' ')}</span><div className="algo-rule-actions">{['ACTIVE', 'PAUSED'].includes(algorithm.status) && <button aria-label={algorithm.status === 'ACTIVE' ? 'Pause algorithm' : 'Resume algorithm'} onClick={() => void changeAlgorithm(algorithm, 'pause')} disabled={busy}>{algorithm.status === 'ACTIVE' ? <Pause size={15} /> : <Play size={15} />}</button>}{!['ENTRY_PENDING', 'MONITORING', 'EXIT_PENDING'].includes(algorithm.status) && <button aria-label="Delete algorithm" onClick={() => void changeAlgorithm(algorithm, 'delete')} disabled={busy}><Trash2 size={15} /></button>}</div>
            {(entryApproval || exitApproval) && <div className="algo-approval"><strong>{exitApproval ? 'Protective exit order' : 'Triggered entry order'} is awaiting your approval.</strong><span>{(exitApproval || entryApproval)!.side} {(exitApproval || entryApproval)!.quantity} {(exitApproval || entryApproval)!.symbol} · approx. ₹{Number((exitApproval || entryApproval)!.estimated_total).toLocaleString('en-IN')}</span><div><button className="algo-approve" onClick={() => void decideOrder((exitApproval || entryApproval)!, 'approve')} disabled={busy}><Check size={14} /> Approve &amp; execute</button><button className="algo-reject" onClick={() => void decideOrder((exitApproval || entryApproval)!, 'reject')} disabled={busy}><X size={14} /> Reject</button></div></div>}
          </article>
        })}</div>}
      </section>
    </div>
  </section>
}
