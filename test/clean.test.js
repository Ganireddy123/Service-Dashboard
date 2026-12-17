'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cleanRows } = require('../lib/clean');

const sourceRows = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'data', 'service-usage.json'),
  'utf8',
));

const row = (overrides = {}) => ({
  date: '2026-10-01',
  service: 'example',
  region: 'us-east-1',
  requests: 100,
  errors: 2,
  p95_ms: 45,
  cost_usd: 2.5,
  ...overrides,
});

test('drops an identical duplicate and keeps one copy', () => {
  const result = cleanRows([row(), row()]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.quarantined.length, 1);
  assert.equal(result.quarantined[0].reason, 'duplicate_row');
});

test('normalizes service casing and reports the repair', () => {
  const result = cleanRows([row({ service: 'Example' })]);
  assert.equal(result.rows[0].service, 'example');
  assert.equal(result.issues.filter((issue) => issue.kind === 'renamed_service').length, 1);
});

test('flips a negative cost sign and keeps the value', () => {
  const result = cleanRows([row({ cost_usd: -130.28 })]);
  assert.equal(result.rows[0].cost_usd, 130.28);
  assert.equal(result.issues[0].kind, 'negative_cost');
});

test('keeps missing latency null and does not count it as zero', () => {
  const result = cleanRows([row({ p95_ms: null })]);
  assert.equal(result.rows[0].p95_ms, null);
  assert.equal(result.issues[0].kind, 'missing_latency');
});

test('rejects invalid dates and impossible request counts', () => {
  const result = cleanRows([row({ date: '2026-02-31' }), row({ errors: 101 })]);
  assert.equal(result.rows.length, 0);
  assert.equal(result.quarantined.length, 2);
});

test('repairs the supplied extract without losing a service day', () => {
  const result = cleanRows(sourceRows);
  const gateway = result.rows.find((item) => item.date === '2026-10-19' && item.service === 'web-gateway');
  const payments = result.rows.find((item) => item.date === '2026-10-19' && item.service === 'payments-api');
  const missingDays = result.issues.filter((issue) => issue.kind === 'missing_day');

  assert.equal(result.rawRows, 241);
  assert.equal(result.rows.length, 240);
  assert.equal(result.quarantined.filter((item) => item.reason === 'duplicate_row').length, 1);
  assert.equal(result.rows.some((item) => item.cost_usd < 0), false);
  assert.equal(result.issues.filter((issue) => issue.kind === 'missing_latency').length, 2);
  assert.equal(result.issues.filter((issue) => issue.kind === 'renamed_service').length, 1);
  assert.equal(result.issues.filter((issue) => issue.kind === 'reassigned_service').length, 1);
  assert.equal(gateway.requests, 588035);
  assert.equal(payments.requests, 95398);
  assert.equal(missingDays.length, 0);
  assert.equal(new Set(result.rows.map((item) => item.service)).size, 8);
  for (const service of new Set(result.rows.map((item) => item.service))) {
    assert.equal(result.rows.filter((item) => item.service === service).length, 30);
  }
});
