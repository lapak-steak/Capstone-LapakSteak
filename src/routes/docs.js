const path = require('node:path');
const express = require('express');
const { apiReference } = require('@scalar/express-api-reference');

const OPENAPI_PATH = path.resolve(__dirname, '../../docs/openapi.yaml');

function createDocsRouter() {
  const router = express.Router();

  router.get('/openapi.yaml', (req, res) => {
    if (req.method) {
      res.type('application/yaml; charset=utf-8');
      res.sendFile(OPENAPI_PATH);
    }
  });

  router.use(
    '/docs',
    (req, res, next) => {
      if (req.method) {
        // Izinkan bundle/font Scalar khusus pada halaman dokumentasi /api/v1/docs
        res.removeHeader('Content-Security-Policy');
      }
      next();
    },
    apiReference({
      url: '/api/v1/openapi.yaml',
      theme: 'purple',
      pageTitle: 'Lapak Steak API Docs (A26-CS033)',
    }),
  );

  return router;
}

module.exports = { createDocsRouter };