export default function LoadingState({ label = 'Memuat data…' }) {
  return <div className="loading-state" role="status" aria-busy="true">
    <span>{label}</span>
    <div className="loading-state-lines" aria-hidden="true">
      <span className="skeleton" /><span className="skeleton" /><span className="skeleton" />
    </div>
  </div>
}
