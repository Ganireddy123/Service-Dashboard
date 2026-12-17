'use strict';

const { median } = require('./clean');

const DAY_MS = 86400000;
const SLO_P95_MS = 500;
const DISPLAY_NAMES = {
  'auth-api': 'Auth API',
  'payments-api': 'Payments API',
  search: 'Search',
  notifications: 'Notifications',
  reports: 'Reports',
  'media-resize': 'Media resize',
  'web-gateway': 'Web gateway',
  ledger: 'Ledger',
};

const addDays = (date, amount) => new Date(Date.parse(`${date}T00:00:00Z`) + amount * DAY_MS)
  .toISOString()
  .slice(0, 10);
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const displayName = (service) => DISPLAY_NAMES[service]
  || service.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');

function aggregate(rows) {
  let requests = 0;
  let errors = 0;
  let cost = 0;
  let p95Weighted = 0;
  let p95Requests = 0;
  const days = new Set();

  for (const row of rows) {
    requests += row.requests;
    errors += row.errors;
    cost += row.cost_usd ?? 0;
    days.add(row.date);
    if (row.p95_ms !== null) {
      p95Weighted += row.p95_ms * row.requests;
      p95Requests += row.requests;
    }
  }

  return {
    requests,
    errors,
    errorRate: requests ? errors / requests : null,
    p95: p95Requests ? p95Weighted / p95Requests : null,
    cost: roundMoney(cost),
    costPer1k: requests ? roundMoney((cost / requests) * 1000) : null,
    days: days.size,
  };
}

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function relativeChange(current, previous) {
  if (current === null || previous === null || previous === 0) return null;
  return (current - previous) / previous;
}

function deltas(current, previous) {
  if (!previous || !previous.days) {
    return { requests: null, errorRate: null, p95: null, cost: null };
  }
  return {
    requests: relativeChange(current.requests, previous.requests),
    errorRate: current.errorRate === null || previous.errorRate === null
      ? null
      : current.errorRate - previous.errorRate,
    p95: relativeChange(current.p95, previous.p95),
    cost: relativeChange(current.cost, previous.cost),
  };
}

function dailyMetrics(rows, date) {
  const metrics = aggregate(rows.filter((row) => row.date === date));
  return {
    date,
    requests: metrics.days ? metrics.requests : null,
    errors: metrics.days ? metrics.errors : null,
    errorRate: metrics.errorRate,
    p95: metrics.p95,
    cost: metrics.days ? metrics.cost : null,
    costPer1k: metrics.costPer1k,
    days: metrics.days,
  };
}

function buildSignals(rows, dates) {
  const serviceNames = [...new Set(rows.map((row) => row.service))];
  const signals = [];
  const highTrendServices = new Set();

  if (dates.length >= 6) {
    const half = Math.floor(dates.length / 2);
    const earlierDates = new Set(dates.slice(0, half));
    const recentDates = new Set(dates.slice(-half));
    for (const service of serviceNames) {
      const serviceRows = rows.filter((row) => row.service === service);
      const earlier = aggregate(serviceRows.filter((row) => earlierDates.has(row.date)));
      const recent = aggregate(serviceRows.filter((row) => recentDates.has(row.date)));
      if (earlier.days < 3 || recent.days < 3) continue;

      const errorIncrease = earlier.errorRate === null || recent.errorRate === null
        ? 0
        : recent.errorRate - earlier.errorRate;
      const errorRatio = earlier.errorRate === 0
        ? (recent.errorRate > 0 ? Infinity : 1)
        : recent.errorRate / earlier.errorRate;
      const p95Increase = earlier.p95 === null || recent.p95 === null
        ? null
        : relativeChange(recent.p95, earlier.p95);
      const worseErrors = errorIncrease >= 0.0025 && errorRatio >= 1.5;
      const worseLatency = p95Increase !== null && p95Increase >= 0.25;
      if (!worseErrors && !worseLatency) continue;

      const high = errorIncrease >= 0.005 || (p95Increase !== null && p95Increase >= 0.5);
      const name = displayName(service);
      if (high) highTrendServices.add(service);
      const p95Detail = earlier.p95 === null || recent.p95 === null
        ? 'p95 unavailable'
        : `p95 ${Math.round(earlier.p95)} → ${Math.round(recent.p95)} ms (+${Math.round(p95Increase * 100)}%)`;
      const errorDetail = earlier.errorRate === null || recent.errorRate === null
        ? 'errors unavailable'
        : `errors ${(earlier.errorRate * 100).toFixed(2)}% → ${(recent.errorRate * 100).toFixed(2)}%`;
      signals.push({
        kind: 'trend',
        service,
        severity: high ? 'high' : 'medium',
        title: `${name} is getting worse`,
        detail: `Last ${recent.days} days vs the ${earlier.days} before: ${p95Detail}, ${errorDetail}.`,
      });
    }
  }

  const byService = serviceNames.map((service) => ({
    service,
    metrics: aggregate(rows.filter((row) => row.service === service)),
  }));
  for (const item of byService) {
    if (
      item.metrics.p95 !== null
      && item.metrics.p95 >= SLO_P95_MS
      && item.metrics.requests >= 1000
      && !highTrendServices.has(item.service)
    ) {
      signals.push({
        kind: 'budget',
        service: item.service,
        severity: item.metrics.p95 >= 800 ? 'medium' : 'low',
        title: `${displayName(item.service)} is over the ${SLO_P95_MS} ms budget`,
        detail: `p95 sits at ${Math.round(item.metrics.p95)} ms across ${item.metrics.requests.toLocaleString('en-US')} requests in this window.`,
      });
    }
  }

  const spenders = byService
    .filter((item) => item.metrics.requests >= 5000 && item.metrics.costPer1k !== null)
    .sort((a, b) => b.metrics.costPer1k - a.metrics.costPer1k);
  if (spenders.length >= 3) {
    const highest = spenders[0];
    const typical = median(spenders.slice(1).map((item) => item.metrics.costPer1k));
    if (typical > 0 && highest.metrics.costPer1k >= typical * 2) {
      const ratio = highest.metrics.costPer1k / typical;
      signals.push({
        kind: 'cost_outlier',
        service: highest.service,
        severity: 'low',
        title: `${displayName(highest.service)} is ${ratio.toFixed(1)}× the fleet median per request`,
        detail: `$${highest.metrics.costPer1k.toFixed(2)} per 1,000 requests, against $${typical.toFixed(2)} for a typical service in this window.`,
      });
    }
  }

  const severityOrder = { high: 0, medium: 1, low: 2 };
  return signals
    .sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity])
    .slice(0, 4);
}

function buildUsagePayload(rows, repairs = [], query = {}, rawRows = rows.length) {
  if (!rows.length) {
    throw new Error('Cannot build a usage dashboard without valid usage rows.');
  }

  const first = rows[0].date;
  const last = rows[rows.length - 1].date;
  const allServices = [...new Set(rows.map((row) => row.service))].sort();
  const requestedService = typeof query.service === 'string' ? query.service.trim() : '';
  const service = allServices.includes(requestedService) ? requestedService : 'all';
  const q = typeof query.q === 'string' ? query.q.trim() : '';
  const fromInput = typeof query.from === 'string' ? query.from : '';
  const toInput = typeof query.to === 'string' ? query.to : '';
  const hasInvalidRange = (fromInput && (!isDate(fromInput) || fromInput < first || fromInput > last))
    || (toInput && (!isDate(toInput) || toInput < first || toInput > last));

  let from = hasInvalidRange ? first : (fromInput || first);
  let to = hasInvalidRange ? last : (toInput || last);
  if (from > to) {
    from = first;
    to = last;
  }

  const dates = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  const days = dates.length;
  const earlierAvailable = Math.floor(
    (Date.parse(`${from}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS,
  );
  const previousDays = earlierAvailable >= days ? days : 0;
  const previousTo = previousDays ? addDays(from, -1) : null;
  const previousFrom = previousDays ? addDays(previousTo, -previousDays + 1) : null;
  const previousDates = previousFrom
    ? new Set(Array.from({ length: previousDays }, (_, index) => addDays(previousFrom, index)))
    : new Set();

  const matchesSearch = (row) => !q
    || row.service.includes(q.toLowerCase())
    || String(row.region || '').toLowerCase().includes(q.toLowerCase());
  const matchesService = (row) => service === 'all' || row.service === service;
  const selectedRows = rows.filter((row) => (
    row.date >= from && row.date <= to && matchesService(row) && matchesSearch(row)
  ));
  const previousRows = previousDates.size
    ? rows.filter((row) => previousDates.has(row.date) && matchesService(row) && matchesSearch(row))
    : [];
  const totals = aggregate(selectedRows);
  const previous = previousRows.length ? aggregate(previousRows) : null;

  const selectedServices = allServices.filter((name) => {
    if (service !== 'all' && name !== service) return false;
    if (!q) return true;
    const serviceRows = rows.filter((row) => row.service === name);
    return serviceRows.some((row) => (
      name.includes(q.toLowerCase())
      || String(row.region || '').toLowerCase().includes(q.toLowerCase())
    ));
  });

  const services = selectedServices.map((name) => {
    const serviceRows = selectedRows.filter((row) => row.service === name);
    const metrics = aggregate(serviceRows);
    const servicePreviousRows = previousRows.filter((row) => row.service === name);
    const prior = servicePreviousRows.length ? aggregate(servicePreviousRows) : null;
    const region = serviceRows[0]?.region ?? rows.find((row) => row.service === name)?.region ?? null;
    const series = dates.map((date) => dailyMetrics(serviceRows, date));
    return {
      service: name,
      region,
      ...metrics,
      previous: prior,
      deltas: deltas(metrics, prior),
      series,
    };
  }).sort((a, b) => b.requests - a.requests || a.service.localeCompare(b.service));

  const daily = dates.map((date) => dailyMetrics(selectedRows, date));
  const signalRows = selectedRows;
  const signals = buildSignals(signalRows, dates.filter((date) => (
    selectedRows.some((row) => row.date === date)
  )));
  const quality = {
    rawRows,
    keptRows: rows.length,
    services: allServices.length,
    days: Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS) + 1,
    repairs: repairs.map(({ kind, date, service: repairedService, note }) => ({
      kind,
      date,
      service: repairedService,
      note,
    })),
  };

  return {
    range: {
      first,
      last,
      from,
      to,
      days,
      previousFrom,
      previousTo,
      previousDays,
    },
    filters: { service, q },
    allServices,
    slo: { p95: SLO_P95_MS },
    totals,
    previous,
    deltas: deltas(totals, previous),
    services,
    daily,
    signals,
    quality,
  };
}

module.exports = { aggregate, buildSignals, buildUsagePayload, displayName };
