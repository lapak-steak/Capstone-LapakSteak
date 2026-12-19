const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  formatDecimal,
  formatQtyId,
  fromMilliUnits,
} = require('../src/utils/units');
const {
  shouldSkipRecipeIngredient,
  getCashierCacheInvalidationScope,
  buildFinanceDescription,
} = require('../src/services/cashier/repositories/cashierRepository');
const {
  formatActivitySummary,
  formatRupiahDisplay,
} = require('../src/services/dashboard/repositories/dashboardRepository');

describe('QA Polish: Cashier Recipe Rules, Smart Cache Scope, & Dashboard Rupiah Format', () => {
  it('melewati pemotongan Es Batu untuk minuman Normal/Hot/Panas namun tetap memotong untuk Dingin/Ice/tanpa opsi', () => {
    const esBatu = { ingredient_name: 'Es Batu' };
    const tehCelup = { ingredient_name: 'Teh Celup' };

    assert.equal(shouldSkipRecipeIngredient(esBatu, { temperature: 'Normal' }), true);
    assert.equal(shouldSkipRecipeIngredient(esBatu, { temperature: 'Hot' }), true);
    assert.equal(shouldSkipRecipeIngredient(esBatu, { temperature: 'Panas' }), true);

    assert.equal(shouldSkipRecipeIngredient(esBatu, { temperature: 'Dingin' }), false);
    assert.equal(shouldSkipRecipeIngredient(esBatu, { temperature: 'Ice' }), false);
    assert.equal(shouldSkipRecipeIngredient(esBatu, null), false);

    assert.equal(shouldSkipRecipeIngredient(tehCelup, { temperature: 'Normal' }), false);
  });

  it('melewati pemotongan Kentang untuk karbo Nasi Putih Pulen namun tetap memotong untuk Kentang/kombinasi/tanpa opsi', () => {
    const kentang = { ingredient_name: 'Kentang' };
    const ayam = { ingredient_name: 'Ayam Fillet' };

    assert.equal(shouldSkipRecipeIngredient(kentang, { carb: 'Nasi Putih Pulen' }), true);
    assert.equal(shouldSkipRecipeIngredient(kentang, { carb: 'Nasi' }), true);

    assert.equal(shouldSkipRecipeIngredient(kentang, { carb: 'Kentang Goreng Renyah' }), false);
    assert.equal(shouldSkipRecipeIngredient(kentang, { carb: 'Nasi + Kentang' }), false);
    assert.equal(shouldSkipRecipeIngredient(kentang, null), false);

    assert.equal(shouldSkipRecipeIngredient(ayam, { carb: 'Nasi Putih Pulen' }), false);
  });

  it('menentukan cakupan invalidasi Smart Cache kasir dengan tepat saat ada atau tidak ada mutasi stok', () => {
    assert.equal(getCashierCacheInvalidationScope(3), null);
    assert.deepEqual(getCashierCacheInvalidationScope(0), ['xai_finance', 'xai_timeseries']);
  });

  it('memformat Rupiah pada recent_activities dengan pemisah ribuan tanpa .00 berlebih', () => {
    assert.equal(formatRupiahDisplay('82000.00'), 'Rp82.000');
    assert.equal(formatRupiahDisplay('1500.50'), 'Rp1.500,50');
    assert.equal(
      formatActivitySummary({
        activity_type: 'cashier_transaction',
        amount_value: '82000.00',
      }),
      'Pesanan kasir Rp82.000',
    );
    assert.equal(
      formatActivitySummary({
        activity_type: 'financial_record',
        sub_type: 'expense',
        amount_value: '1500.00',
        item_label: 'Belanja stok masuk',
      }),
      'Pengeluaran Rp1.500 — Belanja stok masuk',
    );
  });

  it('PR #33: formatQtyId memformat angka Indonesia untuk tampilan, menolak input invalid, & menjaga field numerik API utuh', () => {
    assert.equal(formatQtyId(0), '0');
    assert.equal(formatQtyId('0.000'), '0');
    assert.equal(formatQtyId(1), '1');
    assert.equal(formatQtyId('1.000'), '1');
    assert.equal(formatQtyId('0.015'), '0,015');
    assert.equal(formatQtyId('0.300'), '0,3');
    assert.equal(formatQtyId('1.500'), '1,5');
    assert.equal(formatQtyId('25.000'), '25');
    assert.equal(formatQtyId(1250.5), '1.250,5');

    for (const invalid of [null, undefined, '', '   ', NaN, Infinity, 'abc', false]) {
      assert.throws(
        () => formatQtyId(invalid),
        (err) => err && err.name === 'InvariantError',
      );
    }

    assert.equal(fromMilliUnits(5000), '5.000');
    assert.equal(formatDecimal(1.5, 3), '1.500');
  });

  it('PR #33 (UAT-UI-01): formatActivitySummary menampilkan angka berat Indonesia tanpa 3 desimal Inggris', () => {
    assert.equal(
      formatActivitySummary({
        activity_type: 'stock_mutation',
        sub_type: 'in',
        amount_value: '25.000',
        unit_label: 'kg',
        item_label: 'Ayam Fillet',
      }),
      'Stok masuk 25 kg Ayam Fillet',
    );
    assert.equal(
      formatActivitySummary({
        activity_type: 'stock_mutation',
        sub_type: 'used',
        amount_value: '1.500',
        unit_label: 'kg',
        item_label: 'Buncis',
      }),
      'Pemakaian 1,5 kg Buncis',
    );
    assert.equal(
      formatActivitySummary({
        activity_type: 'stock_mutation',
        sub_type: 'wasted',
        amount_value: '0.300',
        unit_label: 'kg',
        item_label: 'Ayam Fillet UAT',
      }),
      'Bahan rusak 0,3 kg Ayam Fillet UAT',
    );
    assert.equal(
      formatActivitySummary({
        activity_type: 'stock_mutation',
        sub_type: 'used',
        amount_value: '0.010',
        unit_label: 'liter',
        item_label: 'Minyak Goreng UAT',
      }),
      'Pemakaian 0,01 liter Minyak Goreng UAT',
    );
    assert.throws(
      () =>
        formatActivitySummary({
          activity_type: 'stock_mutation',
          sub_type: 'in',
          amount_value: null,
          unit_label: 'kg',
          item_label: 'Ayam Fillet',
        }),
      (err) => err && err.name === 'InvariantError',
    );
  });

  it('PR #33 (UAT-UX-06): buildFinanceDescription memakai [Makan di tempat] dan [Bungkus] serta mempertahankan label meja', () => {
    assert.equal(
      buildFinanceDescription([{ portions: 3, menuName: 'Chicken Steak UAT' }], 'dine_in', null),
      'Penjualan kasir [Makan di tempat]: 3x Chicken Steak UAT',
    );
    assert.equal(
      buildFinanceDescription([{ portions: 1, menuName: 'Chicken Steak UAT' }], 'dine_in', 'Meja 3'),
      'Penjualan kasir [Meja 3]: 1x Chicken Steak UAT',
    );
    assert.equal(
      buildFinanceDescription(
        [
          { portions: 1, menuName: 'Chicken Steak UAT' },
          { portions: 1, menuName: 'Es Teh' },
        ],
        'takeaway',
        null,
      ),
      'Penjualan kasir [Bungkus]: 1x Chicken Steak UAT, 1x Es Teh',
    );
  });
});