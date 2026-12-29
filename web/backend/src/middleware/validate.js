function requireFields(fields) {
  return function (req, res, next) {
    const missing = fields.filter((f) => {
      const v = req.body?.[f];
      return v === undefined || v === null || (typeof v === 'string' && !v.trim());
    });
    if (missing.length) {
      return res.status(400).json({ error: `Missing fields: ${missing.join(', ')}` });
    }
    next();
  };
}

function clampString(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

module.exports = { requireFields, clampString };
