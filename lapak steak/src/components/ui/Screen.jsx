export function Heading({ title, children, subtitle, badge, className }) {
  return <div className={className ? `heading ${className}` : 'heading'}>
    <div>
      {badge ? <div className="heading-title"><h1>{title}</h1>{badge}</div> : <h1>{title}</h1>}
      {subtitle && <p>{subtitle}</p>}
    </div>
    {children}
  </div>
}

export function Panel({ title, children, className = '' }) {
  return <section className={`panel ${className}`}>{title && <h2>{title}</h2>}{children}</section>
}

export function Badge({ children, tone = 'orange' }) {
  return <span className={`badge ${tone}`}>{children}</span>
}
