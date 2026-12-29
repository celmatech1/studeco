#!/usr/bin/env node
/**
 * Offline QA smoke checks for Stude-Co web (aligned with Android)
 * Run: node scripts/qa-smoke.js
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;

function ok(msg) { console.log('  ✓', msg); }
function fail(msg) { failed++; console.error('  ✗', msg); }

console.log('1. Syntax');
['js/config.js', 'js/auth.js', 'js/db.js', 'js/app.js', 'js/admin.js'].forEach((f) => {
  try {
    new Function(fs.readFileSync(path.join(root, f), 'utf8'));
    ok(f);
  } catch (e) {
    fail(f + ': ' + e.message);
  }
});

console.log('2. Required files');
[
  'dashboard.html', 'login.html', 'signup.html', 'admin.html', 'css/styles.css',
  'manifest.webmanifest', 'sw.js', '404.html', 'offline.html', 'robots.txt', 'verify-email.html',
  'PRODUCTION_SCHEMA.sql', 'sql/PHASE1_ALIGN_WITH_APP.sql',
  'backend/src/index.js', 'backend/package.json', 'DEPLOY.md',
  'docs/PHASE1_ALIGNMENT.md', 'docs/PHASE2_ADMIN_CONTROL_PLANE.md',
  'docs/PHASE3_CORE_PARITY.md', 'docs/PHASE4_SECONDARY_FEATURES.md'
].forEach((f) => {
  if (fs.existsSync(path.join(root, f))) ok(f);
  else fail('missing ' + f);
});

console.log('3. Security & alignment markers');
const auth = fs.readFileSync(path.join(root, 'js/auth.js'), 'utf8');
if (auth.includes('sanitizeProfileUpdates')) ok('profile sanitisation present');
else fail('missing sanitizeProfileUpdates');
if (auth.includes('is_profile_private') && auth.includes('is_public')) ok('dual privacy columns');
else fail('missing dual privacy mapping');
if (auth.includes('is_suspended')) ok('suspension handling present');
else fail('missing suspension handling');

const db = fs.readFileSync(path.join(root, 'js/db.js'), 'utf8');
if (db.includes('requireActive')) ok('requireActive present');
else fail('missing requireActive');
if (db.includes('toggleBookmark') && db.includes('post_bookmarks')) ok('bookmarks API present');
else fail('missing bookmarks');
if (db.includes('mapAppConfigToFlags') && db.includes('app_config')) ok('app_config live flags');
else fail('missing app_config mapping');
if (db.includes("reaction")) ok('post_likes reaction support');
else fail('missing reaction support');

const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
if (app.includes('loadMoreFeed') || app.includes('feedOffset')) ok('feed pagination present');
else fail('missing feed pagination');
if (app.includes('applyPlatformBanners')) ok('platform banners present');
else fail('missing platform banners');
if (app.includes('applyNavFeatureVisibility')) ok('nav feature visibility');
else fail('missing nav feature visibility');
if (app.includes('report-post-btn') || app.includes('submitReport')) ok('report controls');
else fail('missing report controls');

const admin = fs.readFileSync(path.join(root, 'js/admin.js'), 'utf8');
if (admin.includes('app_config') && admin.includes('APP_CONFIG_CONTROLS')) ok('admin writes app_config');
else fail('admin not writing app_config');

console.log('4. Backend structure');
const idx = fs.readFileSync(path.join(root, 'backend/src/index.js'), 'utf8');
if (idx.includes('helmet') && idx.includes('rateLimit')) ok('helmet + rate limit');
else fail('backend missing security middleware');

console.log('\n' + (failed ? failed + ' failure(s)' : 'All smoke checks passed'));
process.exit(failed ? 1 : 0);
