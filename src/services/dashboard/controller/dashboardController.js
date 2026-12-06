const env = require('../../../config/env');
const { sendSuccess } = require('../../../utils/response');
const {
  buildDsEmbedUrl,
  checkStreamlitHealth,
  signDsEmbedToken,
} = require('../../../utils/streamlit');
const dashboardRepository = require('../repositories/dashboardRepository');

function createDashboardController({
  repository = dashboardRepository,
  checkStreamlit = checkStreamlitHealth,
  streamlitBaseUrl = env.streamlitDashboardUrl,
  dsTokenSecret,
  dsTokenTtlSeconds = env.dsTokenTtlSeconds,
} = {}) {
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

  async function getDsToken(req, res) {
    const cleanBaseUrl = String(streamlitBaseUrl || '').trim();
    if (!cleanBaseUrl) {
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Status dasbor analitik DS berhasil diperiksa',
        data: {
          streamlit_status: 'degraded',
          embed_url: null,
          expires_in_seconds: 0,
        },
      });
    }

    const health = await checkStreamlit();
    if (health.status !== 'up') {
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Status dasbor analitik DS berhasil diperiksa',
        data: {
          streamlit_status: 'degraded',
          embed_url: null,
          expires_in_seconds: 0,
        },
      });
    }

    const effectiveSecret =
      dsTokenSecret || env.dsTokenSecret || env.jwtAccessSecret || process.env.JWT_ACCESS_SECRET;
    const { token, expiresInSeconds } = signDsEmbedToken({
      user: req.user,
      secret: effectiveSecret,
      ttlSeconds: dsTokenTtlSeconds,
    });
    const embedUrl = buildDsEmbedUrl({
      baseUrl: cleanBaseUrl,
      token,
      halaman: req.query?.halaman,
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Status dasbor analitik DS berhasil diperiksa',
      data: {
        streamlit_status: 'ok',
        embed_url: embedUrl,
        expires_in_seconds: expiresInSeconds,
      },
    });
  }

  return {
    getSummary,
    getAnalytics,
    getDsToken,
  };
}

module.exports = {
  createDashboardController,
};