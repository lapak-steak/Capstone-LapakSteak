export async function exportExcel(name, sheetName, columns, rows) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  })

  sheet.addTable({
    name: 'TabelLaporan',
    ref: 'A1',
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: columns.map(([label]) => ({ name: label, filterButton: true })),
    rows: rows.map(([date, ...values]) => [
      /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : date,
      ...values,
    ]),
  })

  columns.forEach(([, width, numFmt], index) => {
    const column = sheet.getColumn(index + 1)
    column.width = width
    column.alignment = { vertical: 'middle', wrapText: true }
    if (numFmt) column.numFmt = numFmt
  })
  sheet.getRow(1).height = 24

  const bytes = await workbook.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }))
  const link = document.createElement('a')
  link.href = url
  link.download = name + '.xlsx'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportStock(rows) {
  return exportExcel('laporan-stok', 'Laporan Stok', [
    ['Tanggal', 15, 'dd/mm/yyyy'], ['Bahan baku', 28], ['Jenis', 16],
    ['Jumlah', 14, '#,##0.###'], ['Satuan', 12], ['Catatan', 45],
  ], rows.map(row => [row.date, row.name, row.type, row.quantity, row.unit, row.note]))
}
