import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Headphones, Mic, Play, Send, TrendingDown, TrendingUp, X } from 'lucide-react'
import LanguageSelector from './LanguageSelector'
import {
  getLanguageOption,
  getSpeechLocale,
  getSavedReplyLanguage,
  loadVoiceProfile,
  normalizeLanguageCode,
  recordSpokenLanguage,
  recordVoiceQuery,
  NIVESH_LANGUAGES,
} from './languages'

const API = import.meta.env.VITE_API_URL ?? (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://localhost:8000' : '')
type Action = { id: string; label: string }
type Reply = { intent: string; message: string; response_language?: string; ui_action?: string; route_target?: string | null; sources?: { label: string; url?: string | null; timestamp?: string | null }[]; suggested_actions?: Action[]; action_payload?: Record<string, unknown> | null; requires_approval?: boolean }
type Message = { role: 'assistant' | 'user'; text: string; reply?: Reply; orderPlaced?: boolean }
type PendingHandsFreeOrder = { payload: Record<string, unknown>; messageIndex: number }
type RecognitionResult = { 0: { transcript: string } }
type RecognitionEvent = Event & { results: ArrayLike<RecognitionResult> }
type Recognition = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((event: RecognitionEvent) => void) | null; onerror: ((event: Event) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void }
type RecognitionConstructor = new () => Recognition
type VoiceCapture = { stream: MediaStream; context: AudioContext; source: MediaStreamAudioSourceNode; processor: ScriptProcessorNode; silentGain: GainNode; chunks: Float32Array[]; lastSpeechAt: number }
declare global { interface Window { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor } }

function fmtRs(n: number) {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`
  if (n >= 1e3) return `₹${(n / 1e3).toFixed(2)}K`
  return `₹${n.toFixed(2)}`
}

function PortfolioSummaryCard({ reply }: { reply: Reply }) {
  const payload = reply.action_payload as Record<string, unknown> | null
  if (!payload) return null
  const pnl = Number(payload.pnl ?? 0)
  const pnlPct = Number(payload.pnl_pct ?? 0)
  const isGain = pnl >= 0
  return (
    <div className="tfai-portfolio-card">
      <div className="tfai-pc-row">
        <span className="tfai-pc-label">Updated holding</span>
        <strong className="tfai-pc-symbol">{String(payload.symbol ?? '')}</strong>
      </div>
      {payload.units != null && (
        <div className="tfai-pc-grid">
          <span>Units</span><span>{String(payload.units)}</span>
          <span>Avg Price</span><span>₹{Number(payload.avg_price ?? 0).toLocaleString('en-IN')}</span>
          <span>Market Price</span><span>₹{Number(payload.market_price ?? 0).toLocaleString('en-IN')}</span>
          <span>P&amp;L</span>
          <span className={isGain ? 'tfai-pc-gain' : 'tfai-pc-loss'}>
            {isGain ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
            {fmtRs(Math.abs(pnl))} ({isGain ? '+' : '-'}{Math.abs(pnlPct).toFixed(2)}%)
          </span>
        </div>
      )}
      <small className="tfai-pc-note">Portfolio updated</small>
    </div>
  )
}

export default function VoiceAssistant({ onClose, initialPrompt = '', isOpen = true, onNavigate, onPortfolioUpdate, demoPassword }: {
  onClose: () => void
  initialPrompt?: string
  isOpen?: boolean
  onNavigate?: (routeTarget: string) => void
  onPortfolioUpdate?: () => void
  demoPassword: string
}) {
  const [, setVoiceProfile] = useState(() => loadVoiceProfile())
  const [language, setLanguage] = useState(() => getSavedReplyLanguage())
  const [inputLanguage, setInputLanguage] = useState(() => {
    const saved = localStorage.getItem('tradeflow-input-language')
    return saved === 'auto' || NIVESH_LANGUAGES.some(item => item.code === saved) ? saved! : 'auto'
  })
  const [detectedInputLanguage, setDetectedInputLanguage] = useState<string | null>(null)
  const [browserSpeechFallback, setBrowserSpeechFallback] = useState(false)
  const [dictionary] = useState<Record<string,string>>(() => { try { return JSON.parse(localStorage.getItem('tradeflow-dictionary') || '{}') } catch { return {} } })
  const [messages, setMessages] = useState<Message[]>([{ role: 'assistant', text: 'Ask about your portfolio, search market news, or say "open screener" to navigate. Try: "How is my portfolio doing?" or "Add 5 shares of TCS at ₹4200".' }])
  const [value, setValue] = useState(initialPrompt)
  const [transcript, setTranscript] = useState('')
  const [notice, setNotice] = useState('')
  const [listening, setListening] = useState(false)
  const [handsFree, setHandsFree] = useState(false)
  const [handsFreeUnlocked, setHandsFreeUnlocked] = useState(false)
  const [unlockOpen, setUnlockOpen] = useState(false)
  const [unlockPassword, setUnlockPassword] = useState('')
  const [unlockBusy, setUnlockBusy] = useState(false)
  const [pendingHandsFreeOrder, setPendingHandsFreeOrder] = useState<PendingHandsFreeOrder | null>(null)
  const [busy, setBusy] = useState(false)
  const [placingOrder, setPlacingOrder] = useState(false)
  const [apiPopup, setApiPopup] = useState<{ title: string; lines: string[] } | null>(null)
  const rec = useRef<Recognition | null>(null)
  const capture = useRef<VoiceCapture | null>(null)
  const silence = useRef<number | undefined>(undefined)
  const handsFreeRef = useRef(false)
  const handsFreeUnlockedRef = useRef(false)
  const pendingHandsFreeOrderRef = useRef<PendingHandsFreeOrder | null>(null)
  const fromVoice = useRef(false)
  const forceBrowserVoice = useRef(false)
  const speechAudio = useRef<HTMLAudioElement | null>(null)
  const speechObjectUrl = useRef<string | null>(null)
  const speechRequest = useRef<AbortController | null>(null)
  const speechRun = useRef(0)
  const speechBusy = useRef(false)
  useEffect(() => { localStorage.setItem('tradeflow-reply-language', language) }, [language])
  useEffect(() => { localStorage.setItem('tradeflow-input-language', inputLanguage) }, [inputLanguage])
  useEffect(() => { localStorage.setItem('tradeflow-dictionary', JSON.stringify(dictionary)) }, [dictionary])
  useEffect(() => { if (isOpen && initialPrompt) setValue(initialPrompt) }, [initialPrompt, isOpen])
  useEffect(() => { handsFreeRef.current = handsFree }, [handsFree])
  useEffect(() => { handsFreeUnlockedRef.current = handsFreeUnlocked }, [handsFreeUnlocked])
  useEffect(() => { pendingHandsFreeOrderRef.current = pendingHandsFreeOrder }, [pendingHandsFreeOrder])
  useEffect(() => () => { window.clearTimeout(silence.current); rec.current?.stop(); if (capture.current) { capture.current.stream.getTracks().forEach(track=>track.stop()); void capture.current.context.close() }; speechRequest.current?.abort(); speechAudio.current?.pause(); if (speechObjectUrl.current) URL.revokeObjectURL(speechObjectUrl.current); window.speechSynthesis?.cancel() }, [])

  function stopSpeaking() {
    speechRun.current += 1
    speechRequest.current?.abort(); speechRequest.current = null
    speechAudio.current?.pause(); speechAudio.current = null
    if (speechObjectUrl.current) { URL.revokeObjectURL(speechObjectUrl.current); speechObjectUrl.current = null }
    window.speechSynthesis?.cancel()
    speechBusy.current = false
  }

  async function speak(text: string, outputLanguage = language) {
    stopSpeaking()
    const run = speechRun.current
    speechBusy.current = true
    const controller = new AbortController()
    speechRequest.current = controller
    try {
      const response = await fetch(`${API}/api/voice/speak`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,language:outputLanguage}),signal:controller.signal})
      if (run !== speechRun.current) return
      if (response.ok) {
        const url = URL.createObjectURL(await response.blob())
        if (run !== speechRun.current) { URL.revokeObjectURL(url); return }
        speechObjectUrl.current = url
        const audio = new Audio(url)
        speechAudio.current = audio
        audio.onended = () => { URL.revokeObjectURL(url); if (speechObjectUrl.current === url) speechObjectUrl.current = null; if (speechAudio.current === audio) speechAudio.current = null; if (run === speechRun.current) speechBusy.current = false }
        audio.onerror = () => { URL.revokeObjectURL(url); if (speechObjectUrl.current === url) speechObjectUrl.current = null; if (speechAudio.current === audio) speechAudio.current = null; if (run === speechRun.current) speechBusy.current = false }
        await audio.play()
        if (run === speechRun.current) speechRequest.current = null
        return
      }
    } catch (error) { if ((error as Error).name === 'AbortError' || run !== speechRun.current) return }
    if (run !== speechRun.current) return
    if (!window.speechSynthesis) { speechBusy.current = false; setNotice('Speech playback is unavailable; the answer is shown as text.'); return }
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = getSpeechLocale(outputLanguage)
    utterance.onend = () => { if (run === speechRun.current) speechBusy.current = false }
    utterance.onerror = () => { if (run === speechRun.current) { speechBusy.current = false; setNotice('Speech playback failed; the answer is shown as text.') } }
    window.speechSynthesis.speak(utterance)
  }

  async function send(raw = value, transcriptLanguage?: string) {
    const prompt = raw.trim()
    if (!prompt || busy) return
    setValue(''); setBusy(true); setNotice(''); setMessages(current => [...current, {role:'user', text:prompt}])
    const inputMethod = fromVoice.current ? 'speech' : 'typed'; fromVoice.current = false
    const pending = pendingHandsFreeOrderRef.current
    if (handsFreeRef.current && pending) {
      if (/\bconfirm\s+and\s+place\b/i.test(prompt)) {
        setPendingHandsFreeOrder(null)
        pendingHandsFreeOrderRef.current = null
        await placeOrder(pending.payload, pending.messageIndex, true)
      } else if (/\b(cancel|no|stop|reject|नहीं|मत)\b/i.test(prompt)) {
        setPendingHandsFreeOrder(null)
        pendingHandsFreeOrderRef.current = null
        setNotice('Order cancelled. No order was placed.')
        if (handsFreeRef.current) window.setTimeout(startVoice, 250)
      } else {
        setNotice('Say “confirm and place order” to execute, or “cancel” to discard it.')
        if (handsFreeRef.current) window.setTimeout(startVoice, 250)
      }
      setBusy(false)
      return
    }
    const requestLanguage = transcriptLanguage || (inputMethod === 'speech' ? detectedInputLanguage || (inputLanguage === 'auto' ? undefined : inputLanguage) : undefined) || language
    setVoiceProfile(recordVoiceQuery(prompt))
    try {
      const result = await fetch(`${API}/api/assistant`, { method:'POST', credentials:'include', headers:{'Content-Type':'application/json'}, body:JSON.stringify({text:prompt, language:requestLanguage, dictionary, input_method:inputMethod}) })
      if (!result.ok) throw new Error('Assistant API error')
      const reply = await result.json() as Reply
      setMessages(current => [...current, {role:'assistant', text:reply.message, reply}])
      if (reply.intent === 'API_NOT_SET') {
        setApiPopup({
          title: 'AI Assistant API Key Not Configured',
          lines: [
            'No LLM API key (POLLINATIONS_API_KEY or ANTHROPIC_API_KEY) is configured in this environment.',
            'This AI endpoint understands English and Indian-language queries, researches NSE stocks, and prepares review-only order previews.',
            'Add your key to .env to enable live AI replies—all dashboard, portfolio, and order workflows continue working normally.',
          ],
        })
      }
      if (handsFreeRef.current && reply.requires_approval && reply.action_payload) {
        const pendingOrder = { payload: reply.action_payload, messageIndex: messages.length + 1 }
        setPendingHandsFreeOrder(pendingOrder)
        pendingHandsFreeOrderRef.current = pendingOrder
        setNotice('Say “confirm and place order” to execute, or “cancel” to discard it.')
      }
      if (reply.ui_action === 'NAVIGATE' && reply.route_target) {
        onNavigate?.(reply.route_target)
      }
      if (reply.ui_action === 'PORTFOLIO_UPDATED') {
        onPortfolioUpdate?.()
      }
      if (handsFreeRef.current) {
        setNotice('Speaking reply…')
        await speak(reply.message, reply.response_language || 'en')
      }
    } catch {
      setMessages(current => [...current, {role:'assistant', text:'The local assistant service is unavailable. Start the FastAPI service or use typed input after it is running.'}])
    } finally {
      setBusy(false)
      if (handsFreeRef.current && !speechBusy.current) window.setTimeout(startVoice, 250)
    }
  }

  async function sendBrokerRequest(payload: Record<string, unknown>, messageIndex: number, fromHandsFree = false) {
    if (placingOrder) return
    const symbol = String(payload.symbol ?? '').trim().toUpperCase()
    const side = String(payload.side ?? '').trim().toUpperCase()
    const sellAll = Boolean(payload.sell_all)
    const rawQty = payload.quantity != null ? Number(payload.quantity) : null
    if (!symbol || !side || (!sellAll && (!rawQty || !Number.isInteger(rawQty) || rawQty < 1))) {
      setNotice('Invalid broker order details. Please restate the symbol, side, and quantity.')
      return
    }
    setPlacingOrder(true)
    setNotice('')
    try {
      const response = await fetch(`${API}/api/orders/broker-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        credentials: 'include',
        body: JSON.stringify({
          symbol,
          side,
          quantity: sellAll && !rawQty ? null : rawQty,
          sell_all: sellAll,
          order_type: String(payload.order_type ?? 'MARKET').trim().toUpperCase(),
        }),
      })
      const data = await response.json().catch(() => ({})) as {
        detail?: string
        order_id?: string
        side?: string
        symbol?: string
        quantity?: number
        estimated_total?: string | number
      }
      if (!response.ok) {
        setNotice(response.status === 401 ? 'Please sign in to your demo account first so your broker can receive the request.' : (data.detail || 'Could not send request to broker.'))
        return
      }
      const confirmText = `Sent to broker: ${data.side ?? side} ${data.quantity ?? rawQty ?? 'all'} ${data.symbol ?? symbol} (₹${Number(data.estimated_total ?? 0).toLocaleString('en-IN')}). Awaiting broker approval — you will be notified once approved.`
      const confirmReply: Reply = {
        intent: 'BROKER_REQUEST_SENT',
        message: confirmText,
        suggested_actions: [{ id: 'OPEN_PORTFOLIO', label: 'View portfolio' }],
      }
      setMessages(current => [
        ...current.map((msg, idx) => (idx === messageIndex ? { ...msg, orderPlaced: true } : msg)),
        { role: 'assistant', text: confirmText, reply: confirmReply },
      ])
      if (fromHandsFree) {
        setNotice('Speaking confirmation…')
        await speak(confirmText)
        if (handsFreeRef.current && !speechBusy.current) window.setTimeout(startVoice, 250)
      }
    } catch {
      setNotice('Unable to reach the broker order service. Ensure the backend is running.')
    } finally {
      setPlacingOrder(false)
    }
  }

  async function placeOrder(payload: Record<string, unknown>, messageIndex: number, fromHandsFree = false) {
    if (placingOrder) return
    const symbol = String(payload.symbol ?? '').trim().toUpperCase()
    const side = String(payload.side ?? '').trim().toUpperCase()
    const quantity = Number(payload.quantity ?? 0)
    const orderType = String(payload.order_type ?? 'MARKET').trim().toUpperCase()
    if (!symbol || !side || !Number.isInteger(quantity) || quantity < 1) {
      setNotice('Invalid order details. Please restate the symbol, side, and quantity.')
      return
    }
    setPlacingOrder(true)
    setNotice('')
    try {
      const response = await fetch(`${API}/api/portfolio/voice/order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ symbol, side, quantity, order_type: orderType, hands_free: fromHandsFree, hands_free_confirmation: fromHandsFree }),
      })
      const data = await response.json() as {
        detail?: string
        side?: string
        symbol?: string
        quantity?: number
        execution_price?: number
        holding?: Record<string, unknown>
      }
      if (!response.ok) {
        setNotice(data.detail || 'Could not place order.')
        return
      }
      const placedSymbol = (data.symbol ?? symbol).toUpperCase()
      const confirmText = `Order placed: ${data.side ?? side} ${data.quantity ?? quantity} ${placedSymbol} at ₹${Number(data.execution_price ?? 0).toLocaleString('en-IN')}. Your portfolio has been updated.`
      const confirmReply: Reply = {
        intent: 'ORDER_PLACED',
        message: confirmText,
        ui_action: 'PORTFOLIO_UPDATED',
        action_payload: data.holding ?? { symbol: placedSymbol },
        suggested_actions: [
          ...(placedSymbol === 'RELIANCE' ? [{ id: 'OPEN_STOCK_RELIANCE', label: 'View Reliance page' }] : []),
          { id: 'OPEN_PORTFOLIO', label: 'View portfolio' },
        ],
      }
      setMessages(current => [
        ...current.map((msg, idx) => (idx === messageIndex ? { ...msg, orderPlaced: true } : msg)),
        { role: 'assistant', text: confirmText, reply: confirmReply },
      ])
      onPortfolioUpdate?.()
      if (placedSymbol === 'RELIANCE') {
        onNavigate?.('/stock/RELIANCE')
      }
      if (fromHandsFree) {
        setNotice('Speaking order confirmation…')
        await speak(confirmText)
        if (handsFreeRef.current && !speechBusy.current) window.setTimeout(startVoice, 250)
      }
    } catch {
      setNotice('Unable to reach the order service. Ensure the backend is running.')
    } finally {
      setPlacingOrder(false)
    }
  }

  function csrfToken() {
    return document.cookie.split('; ').find(item => item.startsWith('tradeflow_csrf='))?.split('=').slice(1).join('=') || ''
  }

  async function unlockHandsFree(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setUnlockBusy(true); setNotice('')
    try {
      const response = await fetch(`${API}/api/auth/hands-free/unlock`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({ password: unlockPassword }),
      })
      const payload = await response.json().catch(() => ({})) as { detail?: string }
      if (!response.ok) throw new Error(payload.detail || 'Hands-free authorization failed.')
      setHandsFreeUnlocked(true); handsFreeUnlockedRef.current = true; setUnlockOpen(false); setUnlockPassword(''); setHandsFree(true); handsFreeRef.current = true; startVoice()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Hands-free authorization failed.')
    } finally { setUnlockBusy(false) }
  }

  function disableHandsFree() {
    handsFreeRef.current = false; setHandsFree(false); setHandsFreeUnlocked(false); handsFreeUnlockedRef.current = false; setPendingHandsFreeOrder(null); pendingHandsFreeOrderRef.current = null; stopVoice(); stopSpeaking()
  }

  function startVoice() {
    if(forceBrowserVoice.current){startBrowserVoice();return}
    void fetch(`${API}/api/health`).then(result => result.json()).then(status => {
      if (status.voice?.nivesh || status.voice?.sarvam_stt || status.voice?.sarvam) void startNiveshRecording()
      else startBrowserVoice()
    }).catch(() => startBrowserVoice())
  }

  async function startNiveshRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
      const context = new AudioContext()
      const source = context.createMediaStreamSource(stream)
      const processor = context.createScriptProcessor(4096,1,1)
      const silentGain = context.createGain(); silentGain.gain.value = 0
      const session: VoiceCapture = {stream,context,source,processor,silentGain,chunks:[],lastSpeechAt:performance.now()}
      processor.onaudioprocess = event => {
        if (capture.current !== session) return
        const data = event.inputBuffer.getChannelData(0).slice()
        session.chunks.push(data)
        let energy = 0
        for (let i=0;i<data.length;i+=4) energy += data[i]*data[i]
        const rms = Math.sqrt(energy / Math.max(1,Math.ceil(data.length/4)))
        if (rms > 0.012) session.lastSpeechAt = performance.now()
        if (performance.now()-session.lastSpeechAt >= 5000) stopVoice()
        if (session.chunks.length > 5500) stopVoice()
      }
      source.connect(processor); processor.connect(silentGain); silentGain.connect(context.destination)
      capture.current = session; setTranscript(''); setValue(''); setDetectedInputLanguage(null); setBrowserSpeechFallback(false); setNotice(inputLanguage === 'auto' ? 'Listening. Nivesh will transcribe your speech and detect the language.' : `Listening in ${getLanguageOption(inputLanguage).name}.`); setListening(true)
    } catch { setNotice('Microphone access failed. Use browser speech or type your question.'); setListening(false) }
  }

  function encodeWav(chunks: Float32Array[], inputRate: number): string {
    // Merge all captured chunks into one flat array
    const totalLen = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
    const input = new Float32Array(totalLen)
    let offset = 0
    for (const chunk of chunks) { input.set(chunk, offset); offset += chunk.length }

    const outputRate = 16000
    const outputLength = Math.floor(totalLen * outputRate / inputRate)

    // Build WAV header
    const buffer = new ArrayBuffer(44 + outputLength * 2)
    const view = new DataView(buffer)
    const write = (pos: number, str: string) => { for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i)) }
    write(0, 'RIFF'); view.setUint32(4, 36 + outputLength * 2, true)
    write(8, 'WAVE'); write(12, 'fmt ')
    view.setUint32(16, 16, true)   // PCM subchunk size
    view.setUint16(20, 1, true)    // PCM format
    view.setUint16(22, 1, true)    // mono
    view.setUint32(24, outputRate, true)
    view.setUint32(28, outputRate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    write(36, 'data'); view.setUint32(40, outputLength * 2, true)

    // Linear-interpolation downsample — avoids aliasing from the naive step-pick approach
    const ratio = inputRate / outputRate
    for (let i = 0; i < outputLength; i++) {
      const pos = i * ratio
      const lo = Math.floor(pos)
      const hi = Math.min(lo + 1, totalLen - 1)
      const frac = pos - lo
      const sample = input[lo] * (1 - frac) + input[hi] * frac
      const pcm = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)))
      view.setInt16(44 + i * 2, pcm, true)
    }

    // Encode to base64
    const bytes = new Uint8Array(buffer)
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)))
    return btoa(binary)
  }

  async function finishNivesh(session: VoiceCapture) {
    try {
      session.processor.disconnect();session.source.disconnect();session.silentGain.disconnect();session.stream.getTracks().forEach(track=>track.stop());
      const audio=encodeWav(session.chunks,session.context.sampleRate);await session.context.close()
      if (audio.length < 100) {setNotice('No speech was captured. Type your question or try speaking again.');return}
      setNotice('Transcribing speech…')
      const result=await fetch(`${API}/api/voice/transcribe`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({audio,language:inputLanguage,dictionary})})
      if(!result.ok) {
        let detail = 'Voice transcription is unavailable'
        try { const payload = await result.json() as {detail?: string}; detail = payload.detail || detail } catch { /* keep the local message */ }
        throw new Error(detail)
      }
      const data=await result.json() as {text:string;language?:string;provider?:string}
      const detectedLanguage = normalizeLanguageCode(data.language)
      setDetectedInputLanguage(detectedLanguage)
      setBrowserSpeechFallback(false)
      setTranscript(data.text);setValue(data.text);fromVoice.current=true
      if (data.text) {
        if (detectedLanguage) setVoiceProfile(recordSpokenLanguage(detectedLanguage))
        setNotice(`Transcript ready${detectedLanguage ? ` · ${getLanguageOption(detectedLanguage).name} detected` : ''} (${data.provider || 'voice'}). Sending…`)
        await send(data.text, detectedLanguage || (inputLanguage === 'auto' ? undefined : inputLanguage))
      } else {
        setNotice('No speech was recognized; please try again.')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Server speech transcription failed'
      if (message.toLowerCase().includes('api key not configured') || message.toLowerCase().includes('api not set')) {
        setApiPopup({
          title: 'Voice Transcription API Not Configured',
          lines: [
            'Neither NIVESH_TRANSCRIBE_URL (primary STT) nor SARVAM_API_KEY (backup STT) is configured.',
            'This endpoint transcribes spoken audio in English, Hindi, Kannada, Marathi, Gujarati, and Tamil into text for the assistant.',
            'Falling back to browser speech recognition or typed input.',
          ],
        })
      }
      setNotice(`${message}. Falling back to browser speech recognition or typed input.`)
      forceBrowserVoice.current=true
      if(handsFreeRef.current) setHandsFree(false)
      if(window.SpeechRecognition||window.webkitSpeechRecognition) startBrowserVoice()
    }
  }

  function startBrowserVoice() {
    const Constructor = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Constructor) { setHandsFree(false); handsFreeRef.current = false; setNotice('This browser does not support speech recognition. Type your question instead.'); return }
    try {
      const instance = new Constructor()
      // Web Speech has no reliable auto-detection, so honor a manual input-language choice.
      instance.lang = inputLanguage === 'auto' ? (navigator.language || '') : getSpeechLocale(inputLanguage)
      instance.continuous = true; instance.interimResults = true
      instance.onresult = event => {
        const words = Array.from({length:event.results.length}, (_,i) => event.results[i][0].transcript).join(' ').trim()
        setTranscript(words); setValue(words); fromVoice.current = true
        window.clearTimeout(silence.current)
        silence.current = window.setTimeout(() => {
          stopVoice()
          if (words) void send(words, inputLanguage === 'auto' ? undefined : inputLanguage)
          else setNotice('No speech was recognized; please try again.')
        }, 5000)
      }
      instance.onerror = () => { setNotice('Speech input failed. Edit the transcript or type your question.'); stopVoice() }
      instance.onend = () => { setListening(false); rec.current = null }
      rec.current = instance; setTranscript(''); setDetectedInputLanguage(null); setBrowserSpeechFallback(true); setNotice(inputLanguage === 'auto' ? 'Listening with your browser’s default language.' : `Listening with your browser in ${getLanguageOption(inputLanguage).name}.`); setListening(true); instance.start()
      window.clearTimeout(silence.current)
      silence.current = window.setTimeout(() => { stopVoice(); setNotice('No speech was detected. Please try again.') }, 5000)
    } catch { setNotice('Microphone permission or speech recognition is unavailable. Type your question instead.'); setListening(false) }
  }

  function stopVoice() {
    window.clearTimeout(silence.current)
    if(capture.current){const current=capture.current;capture.current=null;setListening(false);void finishNivesh(current);return}
    rec.current?.stop();rec.current=null;setListening(false)
  }

  return <div className={'voice-overlay' + (isOpen ? '' : ' voice-overlay-hidden')} aria-hidden={!isOpen}><section className="voice-panel tfai-panel" aria-label="TradeFlow AI and voice assistant">
    <div className="voice-panel-top"><div><span className="section-kicker">TRADEFLOW AI</span><h3>What would you like to know?</h3></div><button className="icon-button" onClick={onClose} aria-label="Close assistant"><X size={18}/></button></div>
    <div className="tfai-controls">
      <div className="tfai-lang-field"><span>Reply language</span><LanguageSelector value={language} onChange={setLanguage} /></div>
      <label className="tfai-lang-field tfai-input-language"><span>Voice input</span><select aria-label="Voice input language" value={inputLanguage} onChange={event => setInputLanguage(event.target.value)} disabled={listening}><option value="auto">Auto-detect</option>{NIVESH_LANGUAGES.map(option => <option key={option.code} value={option.code}>{option.name}</option>)}</select></label>
      <label className="tfai-toggle-label" aria-label="Toggle hands-free mode">
        <Headphones size={15} />
        <span>Hands-free</span>
        <button type="button" role="switch" aria-checked={handsFree} className={'tfai-toggle' + (handsFree ? ' tfai-toggle-on' : '')} onClick={() => handsFree ? disableHandsFree() : handsFreeUnlocked ? (setHandsFree(true), handsFreeRef.current = true, startVoice()) : setUnlockOpen(true)}>
          <span className="tfai-toggle-thumb" />
        </button>
      </label>
    </div>
    <div className="tfai-messages" aria-live="polite">
      {messages.map((message,index) => (
        <article className={'tfai-message ' + message.role} key={index + '-' + message.text.slice(0,12)}>
          <b>{message.role==='assistant'?'TRADEFLOW':'YOU'}{message.reply?.intent&&<span> · {message.reply.intent.replaceAll('_',' ')}</span>}</b>
          <p>{message.text}</p>
          {message.reply?.ui_action === 'PORTFOLIO_UPDATED' && message.reply.action_payload && (
            <PortfolioSummaryCard reply={message.reply} />
          )}
          {message.reply?.action_payload && message.reply.ui_action !== 'PORTFOLIO_UPDATED' && (message.reply.action_payload as Record<string,unknown>).side != null && (
            <small className="tfai-preview">
              {(message.reply.action_payload as Record<string,unknown>).send_to_broker ? 'Broker request' : 'Order preview'} · {String((message.reply.action_payload as Record<string,unknown>).side)} {(message.reply.action_payload as Record<string,unknown>).quantity != null ? String((message.reply.action_payload as Record<string,unknown>).quantity) : 'ALL'} {String((message.reply.action_payload as Record<string,unknown>).symbol)} · {message.orderPlaced ? ((message.reply.action_payload as Record<string,unknown>).send_to_broker ? 'sent to broker' : 'placed') : 'ready to confirm'}
            </small>
          )}
          {message.reply?.sources?.map((source,i)=><small className="tfai-source" key={i}>Source: {source.label}{source.timestamp ? ' · ' + source.timestamp : ''}</small>)}
          {message.role==='assistant' && <>
            {message.reply?.suggested_actions?.map(action=><button key={action.id} className="tfai-action" disabled={(action.id === 'REVIEW_ORDER' || action.id === 'SEND_TO_BROKER') && (Boolean(message.orderPlaced) || placingOrder)} onClick={() => {
              if (action.id === 'OPEN_PORTFOLIO') { onNavigate?.('/portfolio'); onClose(); return }
              if (action.id === 'OPEN_STOCK_RELIANCE') { onNavigate?.('/stock/RELIANCE'); onClose(); return }
              if (action.id === 'SEND_TO_BROKER' && message.reply?.action_payload) {
                void sendBrokerRequest(message.reply.action_payload, index)
                return
              }
              if (action.id === 'REVIEW_ORDER' && message.reply?.action_payload) {
                void placeOrder(message.reply.action_payload, index)
                return
              }
              setNotice('"' + action.label + '" is available as a suggestion.')
            }}>{action.id === 'REVIEW_ORDER' && message.orderPlaced ? 'Order placed' : action.id === 'SEND_TO_BROKER' && message.orderPlaced ? 'Sent to broker' : action.label}</button>)}
            <button className="tfai-listen" onClick={() => speak(message.text,message.reply?.response_language||'en')}><Play size={12}/> Listen</button>
          </>}
        </article>
      ))}
      {busy&&<div className="tfai-status">Thinking…</div>}
    </div>
    {transcript&&listening&&<div className="tfai-status"><Mic size={13}/> Transcript: “{transcript}”</div>}
    {notice&&<div className="tfai-notice" role="status">{notice}</div>}
    <div className="tfai-quick-prompts">
      {['How is my portfolio?','Best stock?','Total P&L?','Add 5 TCS at 4200','Remove WIPRO'].map(q => (
        <button key={q} className="tfai-quick-btn" onClick={() => { setValue(q); void send(q) }}>{q}</button>
      ))}
    </div>
    <form className="tfai-composer" onSubmit={(event:FormEvent)=>{event.preventDefault();void send()}}><button type="button" className={listening?'tfai-recording':''} aria-label={listening?'Stop listening':'Start voice input'} onClick={()=>listening?stopVoice():startVoice()}>{listening?<span className="tfai-mic-bars" role="status" aria-label="Listening">{Array.from({length:7},(_,i)=><i key={i}/>)}</span>:<Mic size={17}/>}</button><input value={value} onChange={event=>{setValue(event.target.value);fromVoice.current=false}} placeholder="Ask about portfolio, markets, or navigate…" aria-label="Ask TradeFlow"/><button type="submit" disabled={!value.trim()||busy} aria-label="Send question"><Send size={15}/></button></form>
    <footer className="tfai-safety">Hands-free orders require password unlock and a spoken confirmation. AI responses are for education only.</footer>
    {unlockOpen && <div className="tfai-unlock-backdrop"><form className="tfai-unlock-dialog" onSubmit={unlockHandsFree}><button type="button" className="icon-button" onClick={() => setUnlockOpen(false)} aria-label="Close password prompt"><X size={17}/></button><span className="section-kicker">AUTHORIZED SESSION</span><h4>Unlock hands-free mode</h4><p>Demo account password: <strong>{demoPassword}</strong>. For other accounts, enter your account password. This check is required because hands-free mode is available only in an authenticated session.</p><label>Password<input type="password" autoFocus value={unlockPassword} onChange={event => setUnlockPassword(event.target.value)} required /></label><button type="submit" className="tfai-unlock-button" disabled={unlockBusy}>{unlockBusy ? 'Verifying…' : 'Unlock hands-free'}</button></form></div>}
    {apiPopup && (
      <div className="tfai-unlock-backdrop" role="dialog" aria-modal="true" aria-labelledby="tfai-api-popup-title">
        <div className="tfai-unlock-dialog">
          <button type="button" className="icon-button" onClick={() => setApiPopup(null)} aria-label="Close notice"><X size={17}/></button>
          <span className="section-kicker">API KEY NOT CONFIGURED</span>
          <h4 id="tfai-api-popup-title">{apiPopup.title}</h4>
          {apiPopup.lines.map((line, idx) => <p key={idx} style={{ marginBottom: 8 }}>{line}</p>)}
          <button type="button" className="tfai-unlock-button" onClick={() => setApiPopup(null)}>Got it</button>
        </div>
      </div>
    )}
  </section></div>
}
