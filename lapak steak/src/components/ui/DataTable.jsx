import { useState } from 'react'
import Button from './Button'

export default function DataTable({ columns, rows, empty = 'Tidak ada data yang sesuai.', pageSize = 6 }) {
  const [page, setPage] = useState(1)
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  if (page !== currentPage) setPage(currentPage)

  const start = (currentPage - 1) * pageSize
  const visibleRows = rows.slice(start, start + pageSize)

  return <>
    {pageCount > 1 && <nav className="heading mb-3 print:hidden" aria-label="Halaman tabel">
      <small aria-live="polite">Menampilkan {start + 1}–{start + visibleRows.length} dari {rows.length} data</small>
      <div className="actions">
        <Button variant="secondary" className="compact" aria-label="Halaman sebelumnya" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Sebelumnya</Button>
        <span className="badge neutral" aria-label={'Halaman ' + currentPage + ' dari ' + pageCount}>{currentPage} / {pageCount}</span>
        <Button variant="secondary" className="compact" aria-label="Halaman berikutnya" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Berikutnya</Button>
      </div>
    </nav>}
    <div className="table-scroll" role="region" aria-label="Tabel data" tabIndex={0}>
      <table role="table">
        <thead role="rowgroup"><tr role="row">{columns.map(([label]) => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
        <tbody role="rowgroup">{visibleRows.map(row => <tr key={row.id} role="row">{columns.map(([label, cell]) => <td key={label} role="cell"><span className="table-card-label" aria-hidden="true">{label}</span><div className="table-cell">{cell(row)}</div></td>)}</tr>)}</tbody>
      </table>
      {!rows.length && <p className="empty">{empty}</p>}
    </div>
  </>
}
