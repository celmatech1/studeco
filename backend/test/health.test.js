const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

// Lightweight unit-style check without starting the server network bind in CI-less env
describe('backend package', () => {
  it('loads express app module', () => {
    // Avoid listening; just require graph
    process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'test-anon';
    const app = require('../src/index');
    assert.ok(app);
    assert.equal(typeof app.listen, 'function');
  });
});
