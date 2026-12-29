/** Minimal .env loader (no dotenv dependency). */
const fs = require('fs');
const path = require('path');

function loadEnv(filePath) {
  const resolved = filePath || path.join(process.cwd(), '.env');
  if (!fs.existsSync(resolved)) return;
  const text = fs.readFileSync(resolved, 'utf8');
  text.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) return;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  });
}

module.exports = { loadEnv };
