/**
 * Structural tests for AI route (no live API keys required).
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');
const path = require('path');

describe('AI route module', () => {
  it('exports a router', () => {
    // Ensure env does not enable real calls
    process.env.AI_ENABLED = 'false';
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    const router = require(path.join(__dirname, '../src/routes/ai.js'));
    assert.ok(router);
    assert.equal(typeof router, 'function');
  });
});

describe('Auth middleware', () => {
  it('exports requireAuth and requireAdmin', () => {
    const auth = require(path.join(__dirname, '../src/middleware/auth.js'));
    assert.equal(typeof auth.requireAuth, 'function');
    assert.equal(typeof auth.requireAdmin, 'function');
  });
});
