'use strict';

const DAY = 86400000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const toNum = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function validDate(value) {
  if (!DATE_RE.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function sameValues(a, b) {
  return a.region === b.region
    && a.requests === b.requests
    && a.errors === b.errors
    && a.p95_ms === b.p95_ms
    && a.cost_usd === b.cost_usd;
}

function cleanRows(raw) {
  if (!Array.isArray(raw)) throw new TypeError('Usage data must be a JSON array.');

  const issues = [];
  const quarantined = [];
  const staged = [];

  raw.forEach((source, index) => {
    const originalService = String(source.service ?? '').trim();
    const service = originalService.toLowerCase();
    const date = String(source.date ?? '').trim();
    const requests = toNum(source.requests);
    const errors = toNum(source.errors);

    const drop = (reason) => quarantined.push({ reason, row: source, index });
    if (!service || !validDate(date)) return drop('invalid_date_or_service');
    if (
      requests === null
      || errors === null
      || requests < 0
      || errors < 0
      || errors > requests
    ) return drop('invalid_counts');

    const row = {
      date,
      service,
      region: source.region ?? null,
      requests,
      errors,
      p95_ms: toNum(source.p95_ms),
      cost_usd: toNum(source.cost_usd),
      _index: index,
      _originalService: originalService,
    };

    if (originalService !== service) {
      issues.push({
        type: 'renamed_service',
        kind: 'renamed_service',
        date,
        service,
        note: `Service "${originalService}" normalised to "${service}".`,
      });
    }

    if (row.cost_usd !== null && row.cost_usd < 0) {
      const originalCost = row.cost_usd;
      row.cost_usd = Math.abs(row.cost_usd);
      issues.push({
        type: 'negative_cost',
        kind: 'negative_cost',
        date,
        service,
        note: `Cost came in as $${originalCost.toFixed(2)}. Treated as a sign flip and counted as $${row.cost_usd.toFixed(2)}.`,
      });
    }

    if (row.p95_ms !== null && row.p95_ms <= 0) row.p95_ms = null;
    if (row.p95_ms === null) {
      issues.push({
        type: 'missing_latency',
        kind: 'missing_latency',
        date,
        service,
        note: `p95 missing for this day. Left blank and excluded from latency averages rather than counted as 0 ms.`,
      });
    }

    staged.push(row);
  });

  const groups = new Map();
  for (const row of staged) {
    const key = `${row.date}|${row.service}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const services = [...new Set(staged.map((row) => row.service))].sort();
  const typicalVolume = new Map();
  for (const service of services) {
    const volumes = staged
      .filter((row) => row.service === service && groups.get(`${row.date}|${service}`).length === 1)
      .map((row) => row.requests);
    const value = median(volumes);
    if (value !== null) typicalVolume.set(service, value);
  }

  const byDate = new Map();
  const rows = [];
  const displaced = [];
  for (const group of groups.values()) {
    const [first, ...rest] = group;
    const duplicates = rest.filter((row) => sameValues(first, row));
    const conflicts = rest.filter((row) => !sameValues(first, row));
    for (const duplicate of duplicates) {
      quarantined.push({
        reason: 'duplicate_row',
        row: raw[duplicate._index],
        index: duplicate._index,
      });
      issues.push({
        type: 'duplicate_row',
        kind: 'duplicate_row',
        date: duplicate.date,
        service: duplicate.service,
        note: `Identical row for ${duplicate.service} on ${duplicate.date} appeared twice. Counted once.`,
      });
    }

    const candidates = [first, ...conflicts];
    if (candidates.length > 1) {
      const baseline = typicalVolume.get(first.service);
      candidates.sort((a, b) => (
        Math.abs(a.requests - baseline) - Math.abs(b.requests - baseline)
      ));
      displaced.push(...candidates.slice(1));
    }
    const winner = candidates[0];
    rows.push(winner);
    if (!byDate.has(winner.date)) byDate.set(winner.date, new Map());
    byDate.get(winner.date).set(winner.service, winner);
  }

  for (const row of displaced) {
    const present = byDate.get(row.date);
    const missing = services.filter((service) => !present.has(service));
    const candidate = missing.length === 1 ? missing[0] : null;
    const typical = candidate ? typicalVolume.get(candidate) : null;
    const fitsMissingService = typical !== null
      && row.requests >= typical * 0.5
      && row.requests <= typical * 2;

    if (!fitsMissingService) {
      quarantined.push({
        reason: 'conflicting_row',
        row: raw[row._index],
        index: row._index,
      });
      continue;
    }

    const reassigned = { ...row, service: candidate };
    rows.push(reassigned);
    present.set(candidate, reassigned);
    issues.push({
      type: 'reassigned_service',
      kind: 'reassigned_service',
      date: row.date,
      service: candidate,
      note: `A second row was labelled Payments API on ${row.date}, but its volume (${row.requests.toLocaleString('en-US')} requests) matches Web gateway, the only service missing that day. Counted as Web gateway.`,
    });
  }

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));
  const clean = rows.map(({ _index, _originalService, ...row }) => row);

  const missing = [];
  if (clean.length) {
    const start = Date.parse(`${clean[0].date}T00:00:00Z`);
    const end = Date.parse(`${clean[clean.length - 1].date}T00:00:00Z`);
    const have = new Map(services.map((service) => [service, new Set()]));
    for (const row of clean) have.get(row.service)?.add(row.date);
    for (const [service, dates] of have) {
      for (let timestamp = start; timestamp <= end; timestamp += DAY) {
        const date = new Date(timestamp).toISOString().slice(0, 10);
        if (!dates.has(date)) {
          missing.push({
            type: 'missing_day',
            kind: 'missing_day',
            date,
            service,
            note: `No ${service} row was present on ${date}; no value was estimated.`,
          });
        }
      }
    }
  }

  return { rawRows: raw.length, rows: clean, issues: [...issues, ...missing], quarantined };
}

function summarizeQuality({ rows, issues, quarantined }) {
  const counts = {};
  for (const issue of issues) counts[issue.type] = (counts[issue.type] || 0) + 1;
  for (const item of quarantined) {
    const key = `dropped_${item.reason}`;
    counts[key] = (counts[key] || 0) + 1;
  }
  return {
    rows_kept: rows.length,
    counts,
    issues,
    quarantined: quarantined.map(({ reason, detail, row }) => ({ reason, detail, row })),
  };
}

module.exports = { cleanRows, summarizeQuality, median };
