/**
 * Stude-Co Backend – trusted API for operations that must not rely on the browser alone.
 * JWT verification, AI proxy (Gemini primary), admin actions, rate limits, Helmet.
 */
const { loadEnv } = require('./loadEnv');
loadEnv();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const healthRoutes = require('./routes/health');
const aiRoutes = require('./routes/ai');
const adminRoutes = require('./routes/admin');
const meRoutes = require('./routes/me');
const reportsRoutes = require('./routes/reports');
const verifyRoutes = require('./routes/verify');
const pushRoutes = require('./routes/push');
const aiAgentsRoutes = require('./routes/aiAgents');
const storageRoutes = require('./routes/storage');

const app = express();
const PORT = process.env.PORT || 3001;

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Security headers (CSP disabled for flexibility with static frontend; tighten in production if needed)
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// Body size limit – reject oversized payloads early
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        return cb(null, true);
      }
      return cb(new Error('CORS blocked'));
    },
    credentials: true
  })
);

app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: parseInt(process.env.RATE_LIMIT_MAX || '120', 10),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests', code: 'RATE_LIMIT' }
  })
);

// Simple request id for logs (non-cryptographic)
app.use((req, _res, next) => {
  req.requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  next();
});

app.use('/api', healthRoutes);
app.use('/api', aiRoutes);
app.use('/api', adminRoutes);
app.use('/api', meRoutes);
app.use('/api', reportsRoutes);
app.use('/api', verifyRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/ai-agents', aiAgentsRoutes);
app.use('/api', storageRoutes);

// Centralized error handler – never leak stack traces or secrets
app.use((err, req, res, _next) => {
  if (err.message === 'CORS blocked') {
    return res.status(403).json({ error: 'Origin not allowed', code: 'CORS' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Payload too large', code: 'PAYLOAD_TOO_LARGE' });
  }
  console.error(`[${req.requestId || '-'}]`, err.message || err);
  const status = err.status || err.statusCode || 500;
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: status === 500 ? 'Internal server error' : err.message || 'Request failed',
    code: err.code || 'ERROR'
  });
});

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Stude-Co backend listening on :${PORT}`);
  });
}

module.exports = app;
