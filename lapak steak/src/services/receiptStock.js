const normalize = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function receiptRows(text, inventory) {
  const items = inventory.filter(item => item.active)
    .map(item => ({ ...item, match: normalize(item.name) }))
    .filter(item => item.match)
    .sort((a, b) => b.match.length - a.match.length)

  return text.split(/\r?\n/).flatMap(line => {
    const normalized = ' ' + normalize(line) + ' '
    const item = items.find(row => normalized.includes(' ' + row.match + ' '))
    if (!item) return []

    const units = [...line.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|gram|gr|g|liter|ltr|l|ml|pack|pak|pcs|buah|butir)(?![\p{L}\p{N}])/giu)]
    const match = units.length === 1 ? units[0] : undefined
    const quantity = match ? convertUnit(Number(match[1].replace(',', '.')), match[2].toLowerCase(), item.unit.toLowerCase()) : ''
    return [{ itemId: item.id, quantity, source: line.trim() }]
  })
}

const unitAliases = { gram: 'g', gr: 'g', liter: 'l', ltr: 'l', pak: 'pack' }

function convertUnit(quantity, source, target) {
  const from = unitAliases[source] ?? source
  const to = unitAliases[target] ?? target
  if (from === to) return quantity
  if ((from === 'g' && to === 'kg') || (from === 'ml' && to === 'l')) return quantity / 1000
  if ((from === 'kg' && to === 'g') || (from === 'l' && to === 'ml')) return quantity * 1000
  return ''
}
