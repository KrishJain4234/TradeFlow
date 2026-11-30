import {
  ArrowUpRight,
  CircleDollarSign,
  LineChart,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'

type MarketCategoriesProps = {
  onStocks: () => void
  onLearn: () => void
  onIpo: () => void
}

export default function MarketCategories({ onStocks, onLearn, onIpo }: MarketCategoriesProps) {
  return (
    <section className="market-categories-section" aria-labelledby="market-categories-title">
      <div className="market-categories-heading">
        <span className="section-kicker">EXPLORE THE MARKET</span>
        <h2 id="market-categories-title">India's stock market at your words</h2>
        <p>Explore stocks, discover investing guides, and see what TradeFlow is building next.</p>
      </div>
      <div className="market-category-grid">
        <div className="market-category-column">
          <button type="button" className="market-category-card market-category-stocks" onClick={onStocks}>
            <div className="market-category-top">
              <span className="market-category-icon"><LineChart size={20} /></span>
              <ArrowUpRight size={19} />
            </div>
            <div className="market-category-copy">
              <h3>Stocks</h3>
              <p>Explore Indian stocks and market quotes.</p>
            </div>
            <div className="market-category-chart" aria-hidden="true">
              <svg viewBox="0 0 420 110" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="stock-chart-fill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#1677e8" stopOpacity=".22" />
                    <stop offset="100%" stopColor="#1677e8" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d="M0 94 C26 87 28 54 54 63 S89 87 111 59 S144 72 165 44 S200 66 221 38 S255 55 278 33 S319 49 340 22 S383 36 420 8 V110 H0 Z" fill="url(#stock-chart-fill)" />
                <path d="M0 94 C26 87 28 54 54 63 S89 87 111 59 S144 72 165 44 S200 66 221 38 S255 55 278 33 S319 49 340 22 S383 36 420 8" fill="none" stroke="#1677e8" strokeWidth="3" vectorEffect="non-scaling-stroke" />
              </svg>
              <span>Open stock market <ArrowUpRight size={14} /></span>
            </div>
          </button>
          <button type="button" className="market-category-card market-category-bonds" onClick={onLearn}>
            <div className="market-category-top">
              <span className="market-category-icon market-category-icon-green"><ShieldCheck size={19} /></span>
              <ArrowUpRight size={19} />
            </div>
            <div className="market-category-copy">
              <h3>Bonds</h3>
              <p>Learn about yields, coupons, and fixed income.</p>
            </div>
            <span className="market-category-link">Explore the guide <ArrowUpRight size={14} /></span>
            <span className="market-category-rupee" aria-hidden="true">₹</span>
          </button>
        </div>

        <div className="market-category-column">
          <button type="button" className="market-category-card market-category-etfs" onClick={onLearn}>
            <div className="market-category-top">
              <span className="market-category-icon market-category-icon-purple"><CircleDollarSign size={19} /></span>
              <ArrowUpRight size={19} />
            </div>
            <div className="market-category-copy">
              <h3>ETFs</h3>
              <p>Understand index funds and exchange-traded funds.</p>
            </div>
            <div className="market-category-pills" aria-hidden="true">
              <span>INDEX</span><span>DIVERSIFIED</span><span>TRADED</span>
            </div>
            <span className="market-category-link">Explore the guide <ArrowUpRight size={14} /></span>
          </button>
          <button type="button" className="market-category-card market-category-ipos" onClick={onIpo}>
            <div className="market-category-top">
              <span className="market-category-icon market-category-icon-orange"><Sparkles size={19} /></span>
              <ArrowUpRight size={19} />
            </div>
            <div className="market-category-copy">
              <h3>IPOs</h3>
              <p>Preview the primary-market listings experience.</p>
            </div>
            <div className="market-category-ipo-preview" aria-hidden="true">
              <span><i /> Issue overview <b>Sample</b></span>
              <span><i /> Price band <b>Preview</b></span>
              <span><i /> Offer dates <b>Preview</b></span>
            </div>
            <span className="market-category-link">View sample listings <ArrowUpRight size={14} /></span>
          </button>
        </div>
      </div>
    </section>
  )
}
