import { recordedTime } from '../services/inventoryService'
import { dateLabel } from './format'
import { buildStockExportRow, stockQuantityNumFmt } from './stockExportFormat'

const safeCell = value => typeof value === 'string' && /^[\s\uFEFF]*[=+@-]/u.test(value) ? "'" + value : value

async function exportExcel(name, sheetName, columns, rows) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1, showGridLines: false }],
  })

  sheet.addRow(columns.map(([label]) => label))
  for (const [date, ...values] of rows) {
    sheet.addRow([
      /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : safeCell(date),
      ...values.map(safeCell),
    ])
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length } }

  columns.forEach(([, width, numFmt], index) => {
    const column = sheet.getColumn(index + 1)
    column.width = width
    column.alignment = { vertical: 'middle', wrapText: true }
    if (typeof numFmt === 'string') column.numFmt = numFmt
  })
  sheet.getRow(1).height = 26
  sheet.eachRow(row => {
    const header = row.number === 1
    const fill = header ? reportColors.title : row.number % 2 ? reportColors.soft : 'FFFFFFFF'
    columns.forEach(([, , numFmt], index) => {
      const cell = row.getCell(index + 1)
      cell.fill = reportFill(fill)
      cell.border = reportBorder
      cell.font = { bold: header, color: { argb: header ? 'FFFFFFFF' : reportColors.text } }
      cell.alignment = { vertical: 'middle', horizontal: typeof cell.value === 'number' ? 'right' : 'left', indent: 1, wrapText: true }
      if (!header && typeof numFmt === 'function') {
        const format = numFmt(cell.value)
        if (format) cell.numFmt = format
      }
    })
  })

  await downloadWorkbook(name, workbook)
}

async function downloadWorkbook(name, workbook) {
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

const financeLabels = { income: 'Pemasukan', expense: 'Pengeluaran' }
const rupiah = '"Rp" #,##0.00;[Red]-"Rp" #,##0.00'
const reportColors = { title: 'FF713B25', text: 'FF502F23', soft: 'FFFFFCF9' }
const reportFill = color => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: color } })
const reportLine = { style: 'thin', color: { argb: 'FFD8C9BF' } }
const reportBorder = { top: reportLine, bottom: reportLine, left: reportLine, right: reportLine }

export async function exportFinanceReport({ start, end, records }) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Laporan Keuangan', { views: [{ showGridLines: false }] })
  sheet.columns = [{ width: 33 }, { width: 23 }, { width: 23 }, { width: 24 }]

  const categories = new Map()
  const days = new Map()
  const totals = { income: 0, expense: 0 }
  for (const record of records) {
    const amount = Math.round(record.amount * 100)
    const name = record.category || 'Tanpa kategori'
    const key = JSON.stringify([record.type, name])
    const group = categories.get(key) ?? { name, type: record.type, count: 0, amount: 0 }
    group.count += 1
    group.amount += amount
    categories.set(key, group)

    const day = days.get(record.date) ?? { income: 0, expense: 0 }
    day[record.type] += amount
    days.set(record.date, day)
    totals[record.type] += amount
  }

  function banner(value, kind = 'metadata') {
    const row = sheet.addRow([value])
    sheet.mergeCells(row.number, 1, row.number, 4)
    row.height = kind === 'title' ? 32 : 23
    const cell = row.getCell(1)
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
    if (kind === 'title' || kind === 'section') {
      const title = kind === 'title'
      cell.fill = reportFill(title ? reportColors.title : 'FFF3E4DB')
      cell.font = { bold: true, size: title ? 14 : 11, color: { argb: title ? 'FFFFFFFF' : reportColors.text } }
    } else if (kind === 'empty') {
      cell.fill = reportFill(reportColors.soft)
      cell.font = { italic: true, color: { argb: 'FF68594F' } }
      cell.border = reportBorder
    }
  }

  function tableRow(values, { numbersFrom = Infinity, fill = 'FFFFFFFF', bold = false } = {}) {
    const row = sheet.addRow(values.map(safeCell))
    row.height = 22
    values.forEach((_, index) => {
      const cell = row.getCell(index + 1)
      cell.border = reportBorder
      cell.fill = reportFill(fill)
      cell.font = { bold, color: { argb: reportColors.text } }
      cell.alignment = { vertical: 'middle', horizontal: index + 1 >= numbersFrom ? 'right' : 'left', indent: 1 }
    })
    return row
  }

  function headers(values, numbersFrom) {
    return tableRow(values, { numbersFrom, fill: 'FFFAF1EA', bold: true })
  }

  function amounts(row, columns) {
    for (const column of columns) row.getCell(column).numFmt = rupiah
  }

  banner('LAPORAN KEUANGAN — LAPAK STEAK', 'title')
  banner(`Periode: ${start ? dateLabel(start) : 'Awal pencatatan'} – ${end ? dateLabel(end) : 'Tanpa batas akhir'}`)
  banner('Tanggal cetak: ' + recordedTime(new Date()))

  sheet.addRow([])
  banner('Ringkasan Utama', 'section')
  const summaryLabels = headers(['Total Pemasukan', 'Total Pengeluaran', 'Selisih Arus Kas Bersih', 'Jumlah Transaksi'])
  const summaryValues = tableRow([totals.income / 100, totals.expense / 100, (totals.income - totals.expense) / 100, records.length],
    { fill: reportColors.soft, bold: true })
  for (const row of [summaryLabels, summaryValues]) {
    row.height = 30
    row.eachCell(cell => { cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true } })
  }
  summaryValues.getCell(3).fill = reportFill('FFFFF0E4')
  amounts(summaryValues, [1, 2, 3])
  summaryValues.getCell(4).numFmt = '#,##0'

  sheet.addRow([])
  banner('Rekap per Kategori', 'section')
  headers(['Kategori', 'Jenis', 'Jumlah Transaksi', 'Total (Rp)'], 3)
  const categoryRows = [...categories.values()].sort((a, b) =>
    (a.type === b.type ? 0 : a.type === 'income' ? -1 : 1) || a.name.localeCompare(b.name, 'id'))
  for (const { name, type, count, amount } of categoryRows) {
    const row = tableRow([name, financeLabels[type], count, amount / 100], { numbersFrom: 3 })
    row.getCell(3).numFmt = '#,##0'
    amounts(row, [4])
  }
  if (!categoryRows.length) banner('Belum ada transaksi pada periode ini.', 'empty')

  sheet.addRow([])
  banner('Rekap Arus Kas Harian', 'section')
  headers(['Tanggal', 'Pemasukan (Rp)', 'Pengeluaran (Rp)', 'Selisih Harian (Rp)'], 2)
  const firstDayRow = sheet.rowCount + 1
  for (const [date, day] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    const row = tableRow([new Date(date + 'T00:00:00Z'), day.income / 100, day.expense / 100, (day.income - day.expense) / 100], { numbersFrom: 2 })
    row.getCell(1).numFmt = 'dd/mm/yyyy'
    amounts(row, [2, 3, 4])
  }
  if (!days.size) banner('Belum ada transaksi pada periode ini.', 'empty')
  const lastDayRow = sheet.rowCount
  const sum = (column, value) => days.size
    ? { formula: `SUM(${column}${firstDayRow}:${column}${lastDayRow})`, result: value / 100 }
    : 0
  const totalRow = tableRow(['TOTAL', sum('B', totals.income), sum('C', totals.expense), sum('D', totals.income - totals.expense)],
    { numbersFrom: 2, fill: 'FFF3E4DB', bold: true })
  amounts(totalRow, [2, 3, 4])

  await downloadWorkbook('laporan-keuangan', workbook)
}

export function exportStock(rows) {
  return exportExcel('laporan-stok', 'Laporan Stok', [
    ['Tanggal', 15, 'dd/mm/yyyy'], ['Bahan baku', 28], ['Jenis', 16],
    ['Jumlah', 14, stockQuantityNumFmt], ['Satuan', 12], ['Catatan', 45],
  ], rows.map(buildStockExportRow))
}
