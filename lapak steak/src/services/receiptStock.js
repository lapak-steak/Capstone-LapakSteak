const unitAliases = { gram: 'g', gr: 'g', liter: 'l', ltr: 'l', pak: 'pack' }

function unitName(value = '') {
  const key = value.trim().toLowerCase()
  return unitAliases[key] ?? key
}

function convertQuantity(quantity, source, target) {
  const from = unitName(source)
  const to = unitName(target)
  if (from === to) return quantity
  if ((from === 'g' && to === 'kg') || (from === 'ml' && to === 'l')) return quantity / 1000
  if ((from === 'kg' && to === 'g') || (from === 'l' && to === 'ml')) return quantity * 1000
  return 0
}

export function receiptRows(items, ingredients) {
  const active = new Map(ingredients.filter(item => item.active).map(item => [item.id, item]))
  return items.map(item => {
    const ingredient = active.get(item.matched_ingredient_id)
    const converted = ingredient ? convertQuantity(item.qty, item.unit, ingredient.unit) : 0
    const quantity = converted >= 0.001 ? Number(converted.toFixed(3)) : 0
    const subtotal = item.subtotal || item.qty * item.unit_price
    return {
      source: item.raw_name,
      itemId: ingredient?.id ?? '',
      quantity: quantity || '',
      unitCost: quantity && subtotal > 0 ? Number((subtotal / quantity).toFixed(2)) : '',
    }
  })
}
