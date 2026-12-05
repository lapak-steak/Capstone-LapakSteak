const { sendSuccess } = require('../../../utils/response');
const dashboardRepository = require('../repositories/dashboardRepository');

function createDashboardController({ repository = dashboardRepository } = {}) {
  async function getSummary(req, res) {
    const { start_date: startDate, end_date: endDate } = req.query;
    const summary = await repository.getSummary({ startDate, endDate });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Ringkasan dasbor berhasil diambil',
      data: summary,
    });
  }

  async function getAnalytics(req, res) {
    const {
      start_date: startDate,
      end_date: endDate,
      ingredient_id: ingredientId,
    } = req.query;
    const analytics = await repository.getAnalytics({
      startDate,
      endDate,
      ingredientId,
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Data analitik berhasil diambil',
      data: analytics,
    });
  }

  return {
    getSummary,
    getAnalytics,
  };
}

module.exports = {
  createDashboardController,
};