import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { money, number } from '../../utils/format'

export default function KpiCard({ label, value, currency, unit, detail, icon: Icon, tone = 'terracotta', to }) {
  const Card = to ? Link : 'div'
  const linkProps = to ? { to } : {}
  const formatted = value == null ? '—' : currency ? money(value) : number(value)
  const [prefix, amount] = currency && value != null ? formatted.split(/\s+/) : [null, formatted]

  return <Card className="kpi-card" data-tone={tone} {...linkProps}>
    <div className="kpi-card-header">
      <span className="kpi-card-icon"><Icon size={18} aria-hidden="true" /></span>
      <span className="kpi-card-label">{label}</span>
      {to && <span className="kpi-card-arrow" aria-hidden="true"><ArrowUpRight size={15} /></span>}
    </div>
    <div className="kpi-card-metric">
      {prefix && <span className="kpi-card-unit">{prefix}{' '}</span>}
      <strong className="kpi-card-number">{amount}</strong>
      {value != null && unit && <span className="kpi-card-unit">{' '}{unit}</span>}
    </div>
    {detail && <small className="kpi-card-detail">{detail}</small>}
  </Card>
}
