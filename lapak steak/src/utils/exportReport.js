function download(text, type, name) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function exportCsv(name, columns, rows) {
  const quote = value => {
    let text = String(value ?? '')
    if (/^[\s]*[=+@-]/.test(text)) text = "'" + text
    return '"' + text.replaceAll('"', '""') + '"'
  }
  const data = [columns, ...rows]
  download('\uFEFF' + data.map(row => row.map(quote).join(';')).join('\r\n'), 'text/csv;charset=utf-8', name)
}
export function exportStock(rows) {
  exportCsv('laporan-stok.csv', ['Tanggal', 'Bahan baku', 'Jenis', 'Jumlah', 'Satuan', 'Catatan'], rows.map(row => [row.date, row.name, row.type, row.quantity, row.unit, row.note]))
}
