export type LanguageOption = {
  code: string
  name: string
  nativeName: string
  locale?: string
}

export type VoiceProfile = {
  languageCounts: Record<string, number>
  lastSpokenLanguage?: string
  wordCounts: Record<string, number>
  symbolCounts: Record<string, number>
}

const VOICE_PROFILE_KEY = 'tradeflow-voice-profile'
const REPLY_LANGUAGE_KEY = 'tradeflow-reply-language'

/** Languages enabled in TradeFlow's Nivesh voice flow. */
export const NIVESH_LANGUAGES: LanguageOption[] = [
  { code: 'en', name: 'English', nativeName: 'English', locale: 'en-IN' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', locale: 'as-IN' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', locale: 'bn-IN' },
  { code: 'brx', name: 'Bodo', nativeName: 'बऱ', locale: 'brx-IN' },
  { code: 'doi', name: 'Dogri', nativeName: 'डोगरी', locale: 'doi-IN' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', locale: 'gu-IN' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', locale: 'hi-IN' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', locale: 'kn-IN' },
  { code: 'ks', name: 'Kashmiri', nativeName: 'कॉशुर / کٲشُر', locale: 'ks-IN' },
  { code: 'kok', name: 'Konkani', nativeName: 'कोंकणी', locale: 'kok-IN' },
  { code: 'mai', name: 'Maithili', nativeName: 'मैथिली', locale: 'mai-IN' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', locale: 'ml-IN' },
  { code: 'mni', name: 'Manipuri', nativeName: 'মৈতৈলোন্', locale: 'mni-IN' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', locale: 'mr-IN' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली', locale: 'ne-IN' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', locale: 'or-IN' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', locale: 'pa-IN' },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्', locale: 'sa-IN' },
  { code: 'sat', name: 'Santali', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ', locale: 'sat-IN' },
  { code: 'sd', name: 'Sindhi', nativeName: 'سنڌي', locale: 'sd-IN' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', locale: 'ta-IN' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', locale: 'te-IN' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', locale: 'ur-IN' },
]

const LANGUAGE_MAP = new Map(NIVESH_LANGUAGES.map(lang => [lang.code, lang]))

export function normalizeLanguageCode(raw?: string | null): string | null {
  if (!raw) return null
  const cleaned = raw.trim().toLowerCase()
  const base = cleaned.split(/[-_]/)[0]
  if (LANGUAGE_MAP.has(base)) return base
  const byName = NIVESH_LANGUAGES.find(
    lang => lang.name.toLowerCase() === cleaned || lang.nativeName.toLowerCase() === cleaned,
  )
  return byName ? byName.code : null
}

export function getLanguageOption(code: string): LanguageOption {
  return LANGUAGE_MAP.get(code) ?? NIVESH_LANGUAGES[0]
}

export function getSpeechLocale(code: string): string {
  return LANGUAGE_MAP.get(code)?.locale ?? code
}

export function loadVoiceProfile(): VoiceProfile {
  try {
    const raw = localStorage.getItem(VOICE_PROFILE_KEY)
    if (!raw) return { languageCounts: {}, wordCounts: {}, symbolCounts: {} }
    const parsed = JSON.parse(raw) as Partial<VoiceProfile>
    return {
      languageCounts: parsed.languageCounts && typeof parsed.languageCounts === 'object' ? parsed.languageCounts : {},
      lastSpokenLanguage: typeof parsed.lastSpokenLanguage === 'string' ? parsed.lastSpokenLanguage : undefined,
      wordCounts: parsed.wordCounts && typeof parsed.wordCounts === 'object' ? parsed.wordCounts : {},
      symbolCounts: parsed.symbolCounts && typeof parsed.symbolCounts === 'object' ? parsed.symbolCounts : {},
    }
  } catch {
    return { languageCounts: {}, wordCounts: {}, symbolCounts: {} }
  }
}

export function getMostFrequentLanguage(profile: VoiceProfile): string | null {
  let topCode: string | null = null
  let topCount = 0
  for (const [code, count] of Object.entries(profile.languageCounts)) {
    if (!LANGUAGE_MAP.has(code) || typeof count !== 'number' || count <= 0) continue
    if (count > topCount || (count === topCount && code === profile.lastSpokenLanguage)) {
      topCode = code
      topCount = count
    }
  }
  return topCode
}

export function getSavedReplyLanguage(): string {
  const saved = normalizeLanguageCode(localStorage.getItem(REPLY_LANGUAGE_KEY))
  return saved ?? 'en'
}

export function recordSpokenLanguage(rawLanguage: string): VoiceProfile {
  const code = normalizeLanguageCode(rawLanguage)
  const profile = loadVoiceProfile()
  if (!code) return profile
  const next: VoiceProfile = {
    languageCounts: {
      ...profile.languageCounts,
      [code]: (profile.languageCounts[code] ?? 0) + 1,
    },
    lastSpokenLanguage: code,
    wordCounts: profile.wordCounts,
    symbolCounts: profile.symbolCounts,
  }
  try {
    localStorage.setItem(VOICE_PROFILE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors
  }
  return next
}

// Known NSE/BSE ticker symbols to auto-detect in queries
const KNOWN_SYMBOLS = new Set([
  'HDFCBANK','ICICIBANK','SBIN','KOTAKBANK','AXISBANK','INDUSINDBK','BANDHANBNK',
  'TCS','INFY','WIPRO','HCLTECH','TECHM','LTIM','MPHASIS',
  'RELIANCE','ONGC','IOC','BPCL','GAIL',
  'SUNPHARMA','DRREDDY','CIPLA','DIVISLAB','APOLLOHOSP','AUROPHARMA',
  'HINDUNILVR','ITC','NESTLEIND','BRITANNIA','DABUR','MARICO',
  'TATAMOTORS','MARUTI','BAJAJ-AUTO','HEROMOTOCO','EICHERMOT','M&M',
  'ADANIENT','ADANIPORTS','ADANIGREEN','ADANIPOWER',
  'BHARTIARTL','JIOFINANCE','VODAFONE','IDEA',
  'LT','NTPC','POWERGRID','TATAPOWER',
  'ASIANPAINT','ULTRACEMCO','SHREECEM','GRASIM',
  'BAJFINANCE','BAJAJFINSV','HDFC','MUTHOOTFIN',
  'ZOMATO','NYKAA','PAYTM','POLICYBZR',
  'NIFTY','SENSEX','BANKNIFTY','MIDCAP',
])

// Stop words to exclude from word frequency tracking
const STOP_WORDS = new Set([
  'a','an','the','and','or','but','in','on','at','to','for','of','with','by',
  'is','are','was','were','be','been','being','have','has','had','do','does','did',
  'will','would','could','should','may','might','shall','can','need',
  'i','me','my','we','our','you','your','he','his','she','her','it','its','they','their',
  'this','that','these','those','what','which','who','how','when','where','why',
  'get','tell','show','give','find','let','please','want','like','need','make',
  'about','from','into','out','up','down','over','some','any','all','more','most',
  'very','so','just','also','too','than','then','now',
])

export function recordVoiceQuery(rawText: string): VoiceProfile {
  const profile = loadVoiceProfile()
  const text = rawText.trim().toUpperCase()

  // Detect ticker symbols in the query
  const newSymbolCounts = { ...profile.symbolCounts }
  const tokenized = rawText.trim().split(/[\s,.\-/]+/)
  for (const token of tokenized) {
    const upper = token.toUpperCase().replace(/[^A-Z0-9&]/g, '')
    if (upper.length >= 2 && KNOWN_SYMBOLS.has(upper)) {
      newSymbolCounts[upper] = (newSymbolCounts[upper] ?? 0) + 1
    }
  }

  // Also check for full-name mentions of common companies
  const COMPANY_ALIASES: Record<string, string> = {
    'HDFC BANK': 'HDFCBANK', 'ICICI BANK': 'ICICIBANK', 'STATE BANK': 'SBIN',
    'TCS': 'TCS', 'INFOSYS': 'INFY', 'WIPRO': 'WIPRO',
    'RELIANCE': 'RELIANCE', 'TATA MOTORS': 'TATAMOTORS', 'MARUTI': 'MARUTI',
    'SUN PHARMA': 'SUNPHARMA', "DR REDDY": 'DRREDDY', 'CIPLA': 'CIPLA',
    'HINDUSTAN UNILEVER': 'HINDUNILVR', 'ITC': 'ITC', 'NESTLE': 'NESTLEIND',
    'BAJAJ FINANCE': 'BAJFINANCE', 'BHARTI AIRTEL': 'BHARTIARTL', 'ZOMATO': 'ZOMATO',
  }
  for (const [alias, symbol] of Object.entries(COMPANY_ALIASES)) {
    if (text.includes(alias)) {
      newSymbolCounts[symbol] = (newSymbolCounts[symbol] ?? 0) + 1
    }
  }

  // Track word frequencies (excluding stop words and very short tokens)
  const newWordCounts = { ...profile.wordCounts }
  const words = rawText.trim().toLowerCase().split(/[\s,.!?;:()\[\]"']+/)
  for (const word of words) {
    const clean = word.replace(/[^a-z0-9]/g, '')
    if (clean.length >= 3 && !STOP_WORDS.has(clean)) {
      newWordCounts[clean] = (newWordCounts[clean] ?? 0) + 1
    }
  }

  const next: VoiceProfile = {
    ...profile,
    wordCounts: newWordCounts,
    symbolCounts: newSymbolCounts,
  }
  try {
    localStorage.setItem(VOICE_PROFILE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors
  }
  return next
}
