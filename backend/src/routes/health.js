const express = require('express');
const router = express.Router();

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'studeco-backend',
    version: '2.0.0',
    time: new Date().toISOString()
  });
});

module.exports = router;
