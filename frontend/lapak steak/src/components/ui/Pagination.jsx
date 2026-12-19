import Button from './Button'
import { ListHeading } from './Screen'

export default function Pagination({ page, pageCount, onPageChange, title, count, actions }) {
  const hasPages = pageCount > 1 || page > 1

  return <ListHeading title={title} count={count}>
    {(actions || hasPages) && <div className="actions">
      {actions}
      {hasPages && <nav className="actions print:hidden" aria-label={'Halaman ' + title.toLowerCase()}>
        <Button variant="secondary" className="compact" aria-label="Halaman sebelumnya" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Sebelumnya</Button>
        <span className="badge neutral" aria-label={`Halaman ${page} dari ${pageCount}`}>{page} / {pageCount}</span>
        <Button variant="secondary" className="compact" aria-label="Halaman berikutnya" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>Berikutnya</Button>
      </nav>}
    </div>}
  </ListHeading>
}
