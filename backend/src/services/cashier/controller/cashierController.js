const { sendSuccess } = require('../../../utils/response');
const cashierRepository = require('../repositories/cashierRepository');

function createCashierController({ repository = cashierRepository } = {}) {
  async function listTransactions(req, res) {
    const {
      page,
      limit,
      start_date: startDate,
      end_date: endDate,
      service_type: serviceType,
    } = req.query;

    const { transactions, total } = await repository.findAll({
      page,
      limit,
      startDate,
      endDate,
      serviceType,
    });

    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Riwayat pesanan kasir berhasil diambil',
      data: transactions,
      meta: {
        page,
        limit,
        total,
        total_pages: totalPages,
      },
    });
  }

  async function createTransaction(req, res) {
    const {
      service_type: serviceType,
      customer_name: customerName,
      table_label: tableLabel,
      notes,
      items,
    } = req.body;

    const created = await repository.createTransaction({
      serviceType,
      customerName,
      tableLabel,
      notes,
      items,
      userId: req.user.id,
      actorName: req.user.full_name || req.user.username,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Pesanan kasir berhasil dikonfirmasi',
      data: created,
    });
  }

  return {
    listTransactions,
    createTransaction,
  };
}

module.exports = {
  createCashierController,
};
