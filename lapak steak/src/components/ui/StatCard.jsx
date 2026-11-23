export default function StatCard({ label, value, tone, detail }) {
  return <div className="panel stat"><p>{label}</p><strong className={tone}>{value}</strong>{detail && <small>{detail}</small>}</div>
}
