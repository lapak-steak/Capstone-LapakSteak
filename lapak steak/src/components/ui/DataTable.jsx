import { useState } from 'react'
import Pagination from './Pagination'

export default function DataTable({
  columns, rows, empty = 'Tidak ada data yang sesuai.', pageSize = 6,
  title, count, resetKey, actions, children, loading,
}) {
  const [pagination, setPagination] = useState({ resetKey, page: 1 })
  const pageCount = Math.max(1, Math.ceil((rows?.length ?? 0) / pageSize))
  const currentPage = pagination.resetKey === resetKey ? Math.min(pagination.page, pageCount) : 1
  if (pagination.resetKey !== resetKey || pagination.page !== currentPage) {
    setPagination({ resetKey, page: currentPage })
  }

  const start = (currentPage - 1) * pageSize
  const visibleRows = rows?.slice(start, start + pageSize) ?? []

  return <>
    <Pagination page={currentPage} pageCount={pageCount} onPageChange={page => setPagination({ resetKey, page })}
      title={title} count={count} actions={actions} />
    {children}
    {rows == null ? loading : <div key={resetKey} className="table-scroll" role="region" aria-label={title} tabIndex={0}>
      <table role="table">
        <thead role="rowgroup"><tr role="row">{columns.map(([label]) => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
        <tbody role="rowgroup">{visibleRows.map(row => <tr key={row.id} role="row">{columns.map(([label, cell]) => <td key={label} role="cell"><span className="table-card-label" aria-hidden="true">{label}</span><div className="table-cell">{cell(row)}</div></td>)}</tr>)}</tbody>
      </table>
      {!rows.length && <p className="empty">{empty}</p>}
    </div>}
  </>
}
