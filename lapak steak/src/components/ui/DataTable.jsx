export default function DataTable({ columns, rows, empty = 'Tidak ada data yang sesuai.' }) {
  return <div className="table-scroll" role="region" aria-label="Tabel data" tabIndex={0}><table role="table"><thead role="rowgroup"><tr role="row">{columns.map(([label]) => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
    <tbody role="rowgroup">{rows.map(row => <tr key={row.id} role="row">{columns.map(([label, cell]) => <td key={label} role="cell"><span className="table-card-label" aria-hidden="true">{label}</span><div className="table-cell">{cell(row)}</div></td>)}</tr>)}</tbody>
  </table>{!rows.length && <p className="empty">{empty}</p>}</div>
}
