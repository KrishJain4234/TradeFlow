import { ArrowLeft } from 'lucide-react'
import './market.css'

const sampleIpos = [
  { company: 'Aarohan Mobility Systems', window: '10-12 Dec 2026', priceBand: '₹145-₹158', lotSize: '90 shares', status: 'Upcoming' },
  { company: 'Northstar Renewables', window: '15-17 Dec 2026', priceBand: '₹210-₹225', lotSize: '65 shares', status: 'Upcoming' },
  { company: 'Cedar Consumer Technologies', window: 'Dates to be announced', priceBand: 'To be announced', lotSize: 'To be announced', status: 'Upcoming' },
]

export default function IpoPage({ onBack }: { onBack: () => void }) {
  return (
    <section className="ipo-page">
      <button className="ipo-back" onClick={onBack}><ArrowLeft size={16} /> Back to markets</button>
      <div className="ipo-page-header">
        <span className="section-kicker">PRIMARY MARKET</span>
        <h1>IPO listings</h1>
        <p>Review upcoming initial public offerings.</p>
      </div>
      <p className="ipo-sample-notice" role="note">
        Sample data for interface preview only. These fictional offerings are not real IPOs or investment advice.
      </p>
      <div className="ipo-table-wrap">
        <table className="ipo-table">
          <thead>
            <tr>
              <th>Company</th>
              <th>Example offer window</th>
              <th>Example price band</th>
              <th>Example lot size</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {sampleIpos.map(ipo => (
              <tr key={ipo.company}>
                <td><strong>{ipo.company}</strong></td>
                <td>{ipo.window}</td>
                <td>{ipo.priceBand}</td>
                <td>{ipo.lotSize}</td>
                <td><span className="ipo-status">{ipo.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
