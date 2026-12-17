'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cleanRows } = require('../lib/clean');
const { aggregate, buildUsagePayload } = require('../lib/usage');

const sourceRows = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'data', 'service-usage.json'),
  'utf8',
));
const cleaned = cleanRows(sourceRows);
const payload = (query) => buildUsagePayload(
  cleaned.rows,
  cleaned.issues.filter((issue) => issue.kind !== 'missing_day'),
  query,
  cleaned.rawRows,
);

test('defaults to all 30 days and has no earlier equal-length window', () => {
  const result = payload();
  assert.deepEqual(result.range, {
    first: '2026-10-01',
    last: '2026-10-30',
    from: '2026-10-01',
    to: '2026-10-30',
    days: 30,
    previousFrom: null,
    previousTo: null,
    previousDays: 0,
  });
  assert.equal(result.deltas.requests, null);
});

test('daily series reconcile exactly with fleet totals', () => {
  const result = payload();
  assert.equal(
    result.daily.reduce((sum, day) => sum + (day.requests || 0), 0),
    result.totals.requests,
  );
  assert.equal(
    result.daily.reduce((sum, day) => sum + (day.errors || 0), 0),
    result.totals.errors,
  );
  assert.equal(result.services.length, 8);
  assert.equal(result.services[0].requests >= result.services[1].requests, true);
});

test('builds a comparable previous period for a valid seven-day window', () => {
  const result = payload({ from: '2026-10-24', to: '2026-10-30' });
  assert.equal(result.range.previousFrom, '2026-10-17');
  assert.equal(result.range.previousTo, '2026-10-23');
  assert.equal(result.range.previousDays, 7);
  assert.notEqual(result.deltas.requests, null);
});

test('falls back to the full window for unknown service and invalid date filters', () => {
  const result = payload({
    service: 'not-a-service',
    from: '2026-09-01',
    to: '2026-10-30',
  });
  assert.equal(result.filters.service, 'all');
  assert.equal(result.range.from, '2026-10-01');
  assert.equal(result.range.to, '2026-10-30');
});

test('search filters by service name or region', () => {
  assert.deepEqual(payload({ q: 'pay' }).services.map((item) => item.service), ['payments-api']);
  assert.deepEqual(payload({ q: 'eu-west' }).services.map((item) => item.service), ['reports']);
});

test('calculates request-weighted latency and skips null latency days', () => {
  const result = aggregate([
    { date: '2026-10-01', requests: 100, errors: 1, p95_ms: 100, cost_usd: 2 },
    { date: '2026-10-02', requests: 300, errors: 3, p95_ms: 200, cost_usd: 3 },
    { date: '2026-10-03', requests: 1000, errors: 1, p95_ms: null, cost_usd: null },
  ]);
  assert.equal(result.p95, 175);
  assert.equal(result.cost, 5);
  assert.equal(result.days, 3);
});

test('ranks Search as the high-severity worsening signal', () => {
  const result = payload();
  assert.equal(result.signals[0].title, 'Search is getting worse');
  assert.equal(result.signals[0].severity, 'high');
  assert.equal(result.signals.length, 3);
});

test('reports canonical raw/kept counts and six explicit repair events', () => {
  const result = payload();
  assert.equal(result.quality.rawRows, 241);
  assert.equal(result.quality.keptRows, 240);
  assert.equal(result.quality.services, 8);
  assert.equal(result.quality.days, 30);
  assert.equal(result.quality.repairs.length, 6);
});
