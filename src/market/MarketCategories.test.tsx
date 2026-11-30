import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import MarketCategories from './MarketCategories'

describe('homepage market categories', () => {
  it('renders the headline and all four supported category destinations', () => {
    const markup = renderToStaticMarkup(
      <MarketCategories onStocks={() => {}} onLearn={() => {}} onIpo={() => {}} />,
    )

    expect(markup).toContain('India&#x27;s stock market at your words')
    expect(markup).toContain('Stocks</h3>')
    expect(markup).toContain('ETFs</h3>')
    expect(markup).toContain('IPOs</h3>')
    expect(markup).toContain('Bonds</h3>')
    expect(markup).toContain('View sample listings')
    expect(markup.match(/<button\b/g)).toHaveLength(4)
  })
})
