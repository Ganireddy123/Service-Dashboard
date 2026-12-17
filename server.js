'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { cleanRows, summarizeQuality } = require('./lib/clean');
const { buildUsagePayload } = require('./lib/usage');

const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'service-usage.json');
const PORT = process.env.PORT || 3000;

function load() {
  if (!fs.existsSync(DATA_FILE)) {
    console.error(`Data file not found: ${DATA_FILE}\nPut service-usage.json in ./data/ (or set DATA_FILE).`);
    process.exit(1);
  }
  const result = cleanRows(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
  console.log(`Loaded ${result.rows.length} clean rows; ${result.quarantined.length} dropped; ${result.issues.length} issues noted.`);
  return result;
}

const cleaned = load();
const quality = summarizeQuality(cleaned);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const PUBLIC = path.join(__dirname, 'dist');
const usagePayload = buildUsagePayload(cleaned.rows, cleaned.issues, {}, cleaned.rawRows);
let cache = new Map();

function getUsage(url) {
  const key = url.search;
  if (!cache.has(key)) {
    cache.set(key, buildUsagePayload(cleaned.rows, cleaned.issues, Object.fromEntries(url.searchParams), cleaned.rawRows));
  }
  return cache.get(key);
}
setInterval(() => cache.clear(), 60000).unref();

const json = (res, code, body) => {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Cache-Control': 'public, max-age=60',
  });
  res.end(JSON.stringify(body));
};

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/public-routes/usage') {
    return json(res, 200, getUsage(url));
  }
  if (url.pathname === '/api/services') return json(res, 200, [...new Set(cleaned.rows.map((r) => r.service))].sort());
  if (url.pathname === '/api/data-quality') return json(res, 200, quality);
  if (url.pathname === '/api/dashboard') {
    return json(res, 200, usagePayload);
  }
  if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' });

  const file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    const index = path.join(PUBLIC, 'index.html');
    if (fs.existsSync(index)) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return fs.createReadStream(index).pipe(res);
    }
    res.writeHead(404); return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Dashboard: http://localhost:${PORT}`));
