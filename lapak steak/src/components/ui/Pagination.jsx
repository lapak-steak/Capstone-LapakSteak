import Button from './Button'

export default function Pagination({ page, pageCount, pageSize, rowCount, total, onPageChange, label = 'Halaman tabel', itemName = 'data' }) {
  if (pageCount <= 1 && page <= 1) return null
  const start = (page - 1) * pageSize

  return <nav className="heading mb-3 print:hidden" aria-label={label}>
    <small aria-live="polite">{rowCount ? `Menampilkan ${start + 1}–${start + rowCount} dari ${total} ${itemName}` : `Halaman ${page}`}</small>
    <div className="actions">
      <Button variant="secondary" className="compact" aria-label="Halaman sebelumnya" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Sebelumnya</Button>
      <span className="badge neutral" aria-label={`Halaman ${page} dari ${pageCount}`}>{page} / {pageCount}</span>
      <Button variant="secondary" className="compact" aria-label="Halaman berikutnya" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>Berikutnya</Button>
    </div>
  </nav>
}
