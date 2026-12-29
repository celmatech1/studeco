#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = ['js/config.js','js/auth.js','js/db.js','js/app.js','js/admin.js'];
let failed = 0;
for (const f of files) {
  try {
    new Function(fs.readFileSync(path.join(root, f), 'utf8'));
    console.log('OK  ', f);
  } catch (e) {
    failed++;
    console.error('FAIL', f, e.message);
  }
}
process.exit(failed ? 1 : 0);
