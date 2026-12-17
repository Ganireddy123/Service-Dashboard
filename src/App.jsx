import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Card,
  CssBaseline,
  Divider,
  InputAdornment,
  MenuItem,
  Select,
  Stack,
  TextField,
  ThemeProvider,
  Typography,
  createTheme,
  useMediaQuery,
} from '@mui/material';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const displayNames = {
  'auth-api': 'Auth API',
  'payments-api': 'Payments API',
  search: 'Search',
  notifications: 'Notifications',
  reports: 'Reports',
  'media-resize': 'Media resize',
  'web-gateway': 'Web gateway',
  ledger: 'Ledger',
};

const theme = createTheme({
  palette: {
    mode: 'light',
    background: { default: 'hsl(40 30% 97%)', paper: '#ffffff' },
    text: { primary: 'hsl(220 18% 11%)', secondary: 'hsl(220 9% 44%)' },
    primary: { main: 'hsl(220 18% 11%)', contrastText: 'hsl(40 30% 97%)' },
    secondary: { main: 'hsl(40 18% 93%)' },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: 'Inter, sans-serif',
    button: { textTransform: 'none', fontWeight: 500 },
  },
});

function useQueryState() {
  const read = () => Object.fromEntries(new URLSearchParams(window.location.search));
  const [state, setState] = useState(read);
  useEffect(() => {
    const onPop = () => setState(read());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const update = (values) => {
    setState((old) => {
      const next = { ...old, ...values };
      Object.entries(next).forEach(([key, value]) => {
        if (!value || value === 'all') delete next[key];
      });
      const params = new URLSearchParams(next);
      window.history.replaceState({}, '', params.toString() ? `/?${params}` : '/');
      return next;
    });
  };
  return [state, update];
}

const compact = (value) =>
  value == null ? '–' : Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
const grouped = (value) => value == null ? '–' : Intl.NumberFormat('en-US').format(Math.round(value));
const money = (value) => value == null ? '–' : `$${Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}`;
const pct = (value, digits = 2) => value == null ? '–' : `${(value * 100).toFixed(digits)}%`;
const shortDate = (date) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
const longDate = (date) => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
const name = (slug) => displayNames[slug] || slug.split('-').map((x) => x[0].toUpperCase() + x.slice(1)).join(' ');

function Delta({ value, points = false, neutral = false }) {
  if (value == null) return <Typography sx={{ color: 'text.secondary', fontSize: 11 }}>no earlier period</Typography>;
  const flat = points ? Math.abs(value) < 0.0005 : Math.abs(value) < 0.005;
  if (flat) return <Typography sx={{ color: 'text.secondary', fontSize: 11 }}>flat</Typography>;
  const color = neutral ? 'text.secondary' : value < 0 ? 'hsl(160 55% 30%)' : 'hsl(4 70% 45%)';
  const label = points
    ? `${value >= 0 ? '+' : '−'}${(Math.abs(value) * 100).toFixed(2)} pp`
    : `${value >= 0 ? '+' : '−'}${(Math.abs(value) * 100).toFixed(0)}%`;
  return <Typography sx={{ color, fontSize: 11 }}>{label}</Typography>;
}

function TopBar() {
  return (
    <Box component="header" sx={{
      height: 52, position: 'sticky', top: 0, zIndex: 20,
      bgcolor: 'rgba(250,248,243,.94)', backdropFilter: 'blur(12px)',
      borderBottom: '1px solid rgba(38,38,35,.12)',
    }}>
      <Box sx={{ maxWidth: 1440, height: '100%', mx: 'auto', px: { xs: 2, sm: 3, lg: 4 }, display: 'flex', alignItems: 'center' }}>
        <Stack direction="row" alignItems="center" spacing={1.25}>
          <Box sx={{ width: 24, height: 24, borderRadius: '50%', bgcolor: '#1c1c1a', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 600 }}>S</Box>
          <Typography sx={{ fontSize: 14, fontWeight: 600 }}>Signal</Typography>
          <Typography sx={{ display: { xs: 'none', sm: 'block' }, color: 'text.secondary', fontSize: 12 }}>Service operations</Typography>
        </Stack>
      </Box>
    </Box>
  );
}

function ChartTooltip({ active, payload, metric }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  const headline = metric === 'Traffic'
    ? `${grouped(point.requests)} requests`
    : metric === 'Error rate'
      ? `${pct(point.errorRate)} error rate`
      : `${Math.round(point.p95)} ms`;
  return (
    <Box sx={{ bgcolor: '#fff', border: '1px solid rgba(38,38,35,.16)', borderRadius: 1.5, px: 1.5, py: 1.25, boxShadow: '0 8px 24px rgba(38,38,35,.12)' }}>
      <Typography sx={{ fontSize: 12, fontWeight: 600 }}>{longDate(point.date)}</Typography>
      <Typography sx={{ fontSize: 13, mt: 0.25 }}>{headline}</Typography>
      <Typography sx={{ color: 'text.secondary', fontSize: 11, mt: 0.25 }}>{grouped(point.errors)} errors · {Math.round(point.p95)} ms p95</Typography>
    </Box>
  );
}

function App() {
  const [query, setQuery] = useQueryState();
  const [payload, setPayload] = useState(null);
  const [search, setSearch] = useState(query.q || '');
  const [metric, setMetric] = useState('Traffic');
  const isMobile = useMediaQuery('(max-width:640px)');

  useEffect(() => {
    const timer = setTimeout(() => setQuery({ q: search }), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => { if (value) params.set(key, value); });
    fetch(`/api/public-routes/usage${params.toString() ? `?${params}` : ''}`)
      .then((response) => response.json())
      .then(setPayload)
      .catch(() => setPayload(null));
  }, [query.service, query.q, query.from, query.to]);

  useEffect(() => { if (query.q !== undefined) setSearch(query.q); }, [query.q]);

  const preset = (days) => {
    if (!payload) return;
    const to = payload.range.last;
    const from = new Date(`${to}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - days + 1);
    setQuery({ from: from.toISOString().slice(0, 10), to });
  };

  const worstError = useMemo(() => {
    if (!payload) return null;
    return [...payload.services].sort((a, b) => b.errorRate - a.errorRate)[0];
  }, [payload]);
  const worstP95 = useMemo(() => {
    if (!payload) return null;
    return [...payload.services].sort((a, b) => (b.p95 || 0) - (a.p95 || 0))[0];
  }, [payload]);
  const topSpender = useMemo(() => {
    if (!payload) return null;
    return [...payload.services].sort((a, b) => b.cost - a.cost)[0];
  }, [payload]);

  if (!payload) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <TopBar />
        <Box sx={{ maxWidth: 1180, mx: 'auto', px: { xs: 2.5, md: 4 }, py: 8 }}>
          <Typography>Loading service health…</Typography>
        </Box>
      </ThemeProvider>
    );
  }

  const t = payload.totals;
  const dailyKey = metric === 'Traffic' ? 'requests' : metric === 'Error rate' ? 'errorRate' : 'p95';
  const chartColor = metric === 'Error rate' ? 'hsl(4 70% 45%)' : 'hsl(174 62% 24%)';
  const activeRange = `${shortDate(payload.range.from)} – ${shortDate(payload.range.to)}, ${payload.range.to.slice(0, 4)} · ${payload.range.days} days of traffic, errors, latency and spend.`;

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400&family=Instrument+Serif&family=Inter:wght@400;500;600&display=swap');
        * { box-sizing: border-box; }
        body { margin: 0; overflow-x: hidden; }
        .recharts-area-area { opacity: .9; }
        table, .tabular { font-variant-numeric: tabular-nums; }
      `}</style>
      <TopBar />
      <Box component="main" sx={{ maxWidth: 1440, minHeight: 'calc(100vh - 52px)', mx: 'auto', px: { xs: 2, sm: 3, lg: 4 }, pb: { xs: 3, lg: 2 } }}>
        <Box sx={{ borderBottom: '1px solid rgba(38,38,35,.12)', py: { xs: 2, md: 2.5 }, display: 'flex', flexDirection: { xs: 'column', xl: 'row' }, justifyContent: 'space-between', alignItems: { xs: 'stretch', xl: 'flex-end' }, gap: 1.5 }}>
          <Box>
            <Stack direction="row" alignItems="center" spacing={1}>
              <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'hsl(174 62% 24%)' }} />
              <Typography sx={{ color: 'text.secondary', fontSize: 10, letterSpacing: '0.2em', fontWeight: 600 }}>SERVICE OPERATIONS</Typography>
            </Stack>
            <Typography component="h1" sx={{ fontFamily: 'Instrument Serif, serif', fontSize: { xs: '2.35rem', md: '2.8rem' }, lineHeight: 1.02, letterSpacing: '-0.015em', mt: 0.5 }}>Service health</Typography>
            <Typography sx={{ color: 'text.secondary', fontSize: 12, mt: 0.5, maxWidth: 650 }}>{activeRange}</Typography>
          </Box>
          <Stack spacing={1} alignItems={{ xs: 'stretch', md: 'flex-end' }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
              <Stack direction="row" sx={{ p: 0.5, border: '1px solid rgba(38,38,35,.14)', borderRadius: 99, width: 'fit-content' }}>
                {[7, 14, 30].map((days) => (
                  <Button key={days} onClick={() => preset(days)} sx={{ minWidth: 38, height: 28, px: 1, borderRadius: 99, fontSize: 12, bgcolor: payload.range.days === days ? '#1c1c1a' : 'transparent', color: payload.range.days === days ? '#faf8f3' : 'text.secondary', '&:hover': { bgcolor: payload.range.days === days ? '#1c1c1a' : 'secondary.main' } }}>{days}d</Button>
                ))}
              </Stack>
              <Stack direction="row" alignItems="center" spacing={0.75} sx={{ width: { xs: '100%', sm: 'auto' }, minWidth: 0 }}>
                <TextField type="date" size="small" value={payload.range.from} onChange={(e) => setQuery({ from: e.target.value })} inputProps={{ min: payload.range.first, max: payload.range.last }} sx={{ width: { xs: 'calc(50% - 10px)', sm: 140 }, '& .MuiInputBase-root': { height: 36, fontSize: 12 } }} />
                <Typography sx={{ color: 'text.secondary', fontSize: 12 }}>–</Typography>
                <TextField type="date" size="small" value={payload.range.to} onChange={(e) => setQuery({ to: e.target.value })} inputProps={{ min: payload.range.first, max: payload.range.last }} sx={{ width: { xs: 'calc(50% - 10px)', sm: 140 }, '& .MuiInputBase-root': { height: 36, fontSize: 12 } }} />
              </Stack>
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
              <TextField size="small" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search service or region" InputProps={{ startAdornment: <InputAdornment position="start"><SearchRoundedIcon sx={{ fontSize: 14, color: 'text.secondary' }} /></InputAdornment> }} sx={{ width: { xs: '100%', sm: 208 }, '& .MuiInputBase-root': { height: 36, fontSize: 12 } }} />
              <Select size="small" value={payload.filters.service === 'all' ? 'all' : payload.filters.service} onChange={(e) => setQuery({ service: e.target.value })} sx={{ width: { xs: '100%', sm: 152 }, height: 36, fontSize: 12 }}>
                <MenuItem value="all">All services</MenuItem>
                {payload.allServices.map((service) => <MenuItem key={service} value={service}>{name(service)}</MenuItem>)}
              </Select>
            </Stack>
          </Stack>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 1.25, mt: 1.75 }}>
          {[
            { label: 'Requests', value: compact(t.requests), delta: payload.deltas.requests, neutral: true, foot: `${grouped(t.requests / payload.range.days)} per day` },
            { label: 'Error rate', value: pct(t.errorRate), delta: payload.deltas.errorRate, points: true, foot: `worst · ${worstError ? name(worstError.service) : '–'} ${worstError ? pct(worstError.errorRate) : ''}` },
            { label: 'p95 latency', value: t.p95 == null ? '–' : `${Math.round(t.p95)} ms`, delta: payload.deltas.p95, foot: `slowest · ${worstP95 ? name(worstP95.service) : '–'} ${worstP95?.p95 == null ? '' : `${Math.round(worstP95.p95)} ms`}` },
          ].map((card) => (
            <Card key={card.label} elevation={0} sx={{ border: '1px solid rgba(38,38,35,.16)', p: { xs: 1.75, md: 2 }, borderRadius: 3 }}>
              <Typography sx={{ color: 'text.secondary', fontSize: 10, letterSpacing: '0.16em', fontWeight: 600 }}>{card.label.toUpperCase()}</Typography>
              <Typography className="tabular" sx={{ fontSize: { xs: 27, md: 29 }, lineHeight: 1.1, fontWeight: 600, letterSpacing: '-0.02em', mt: 0.25 }}>{card.value}</Typography>
              <Delta value={card.delta} points={card.points} neutral={card.neutral} />
              <Typography noWrap sx={{ color: 'text.secondary', fontSize: 10.5, mt: 0.5 }}>{card.foot}</Typography>
            </Card>
          ))}
        </Box>

        <Card elevation={0} sx={{ mt: 1.25, border: '1px solid rgba(38,38,35,.12)', bgcolor: 'rgba(255,255,255,.5)', borderRadius: 2, px: 2, py: 1, display: 'flex', flexWrap: 'wrap', gap: { xs: 1, md: 2.5 }, alignItems: 'center' }}>
          <Typography sx={{ color: 'text.secondary', fontSize: 12 }}>Spend <Box component="span" sx={{ color: 'text.primary', fontWeight: 600, fontVariantNumeric: 'tabular-nums', ml: 0.5 }}>{money(t.cost)}</Box></Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: 12 }}>{money(t.costPer1k)} <Box component="span" sx={{ color: 'text.secondary' }}>per 1,000 requests</Box></Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: 12 }}>Top spender <Box component="span" sx={{ color: 'text.primary', fontWeight: 600, ml: 0.5 }}>{topSpender ? name(topSpender.service) : '–'} {topSpender ? money(topSpender.cost) : ''}</Box></Typography>
        </Card>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', xl: 'minmax(0, 1.02fr) minmax(0, .98fr)' }, gap: 1.5, mt: 1.5, alignItems: 'start' }}>
        <Box sx={{ display: 'grid', alignContent: 'start', gap: 1.5, minWidth: 0 }}>
        <Card elevation={0} sx={{ border: '1px solid rgba(38,38,35,.16)', borderRadius: 3, overflow: 'hidden' }}>
          <Box sx={{ height: 42, px: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>Worth your attention</Typography>
            <Typography sx={{ color: 'text.secondary', fontSize: 10, letterSpacing: '0.14em', fontWeight: 600, textTransform: 'uppercase' }}>{payload.signals.length ? `${payload.signals.length} ${payload.signals.length === 1 ? 'signal' : 'signals'}` : 'All clear'}</Typography>
          </Box>
          <Divider />
          {payload.signals.length ? payload.signals.map((signal) => (
            <Box key={`${signal.kind}-${signal.service}`} sx={{ px: 2, py: 0.9, display: 'flex', alignItems: 'center', gap: 1, borderBottom: '1px solid rgba(38,38,35,.08)', '&:last-child': { borderBottom: 0 } }}>
              <Box sx={{ width: 6, height: 6, flex: '0 0 auto', borderRadius: '50%', bgcolor: signal.severity === 'high' ? 'hsl(4 70% 45%)' : signal.severity === 'medium' ? 'hsl(30 88% 40%)' : 'hsl(220 9% 44%)' }} />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                  <Typography sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3 }}>{signal.title}</Typography>
                  <Typography sx={{ color: signal.severity === 'high' ? 'hsl(4 70% 45%)' : signal.severity === 'medium' ? 'hsl(30 88% 40%)' : 'text.secondary', fontSize: 9, letterSpacing: '0.12em', textTransform: 'uppercase', flex: '0 0 auto' }}>{signal.severity === 'high' ? 'Act now' : signal.severity === 'medium' ? 'Watch' : 'Note'}</Typography>
                </Stack>
                <Typography sx={{ color: 'text.secondary', fontSize: 10.5, mt: 0.2, lineHeight: 1.35 }}>{signal.detail}</Typography>
              </Box>
              {payload.filters.service !== signal.service && (
                <Button onClick={() => setQuery({ service: signal.service })} size="small" sx={{ flex: '0 0 auto', height: 25, minWidth: 0, px: 1, border: '1px solid rgba(38,38,35,.16)', borderRadius: 99, color: 'text.primary', fontSize: 10, '&:hover': { bgcolor: 'text.primary', color: 'background.paper' } }}>Focus ↗</Button>
              )}
            </Box>
          )) : (
            <Box sx={{ px: 2.5, py: 2 }}>
              <Typography sx={{ color: 'text.secondary', fontSize: 12 }}>Nothing moved much in this window. Widen the date range to compare against an earlier period.</Typography>
            </Box>
          )}
        </Card>

        <Card elevation={0} sx={{ mt: 3, border: '1px solid rgba(38,38,35,.16)', borderRadius: 3, overflow: 'hidden' }}>
          <Box sx={{ height: 48, px: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Box>
              <Typography sx={{ fontSize: 14, fontWeight: 600 }}>Daily trend</Typography>
              <Typography sx={{ color: 'text.secondary', fontSize: 11, mt: 0.25 }}>{payload.filters.service === 'all' ? `${payload.services.length} services` : name(payload.filters.service)}</Typography>
            </Box>
            <Stack direction="row" sx={{ p: 0.5, border: '1px solid rgba(38,38,35,.12)', borderRadius: 99 }}>
              {['Traffic', 'Error rate', 'p95'].map((item) => (
                <Button key={item} onClick={() => setMetric(item)} sx={{ height: 26, minWidth: 0, px: 1, borderRadius: 99, fontSize: 11, bgcolor: metric === item ? '#1c1c1a' : 'transparent', color: metric === item ? '#faf8f3' : 'text.secondary', '&:hover': { bgcolor: metric === item ? '#1c1c1a' : 'secondary.main' } }}>{item}</Button>
              ))}
            </Stack>
          </Box>
          <Divider />
          <Box sx={{ height: { xs: 190, xl: 210 }, px: { xs: 0.5, md: 1 }, pt: 0.5 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={payload.daily} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
                <defs>
                  <linearGradient id="trafficFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(174 62% 24%)" stopOpacity={0.16} />
                    <stop offset="100%" stopColor="hsl(174 62% 24%)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="hsl(38 15% 91%)" />
                <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={26} axisLine={false} tickLine={false} tick={{ fill: 'hsl(220 9% 48%)', fontSize: 11 }} />
                <YAxis domain={[0, 'auto']} axisLine={false} tickLine={false} tick={{ fill: 'hsl(220 9% 48%)', fontSize: 11 }} tickFormatter={(v) => metric === 'Traffic' ? compact(v) : metric === 'Error rate' ? `${(v * 100).toFixed(1)}%` : Math.round(v)} />
                {metric === 'Traffic' && <Area type="monotone" dataKey={dailyKey} stroke="hsl(174 62% 24%)" strokeWidth={1.75} fill="url(#trafficFill)" />}
                {metric !== 'Traffic' && <Line type="monotone" dataKey={dailyKey} stroke={chartColor} strokeWidth={1.75} dot={false} connectNulls />}
                {metric === 'p95' && <ReferenceLine y={500} stroke="hsl(30 88% 40%)" strokeDasharray="5 5" label={{ value: '500 ms budget', position: 'insideTopRight', fill: 'hsl(30 88% 40%)', fontSize: 10 }} />}
                <Tooltip content={<ChartTooltip metric={metric} />} cursor={{ stroke: 'hsl(220 9% 44%)', strokeDasharray: '3 3' }} />
              </ComposedChart>
            </ResponsiveContainer>
          </Box>
        </Card>

        <Box component="details" sx={{ border: '1px solid rgba(38,38,35,.14)', bgcolor: 'rgba(255,255,255,.6)', borderRadius: 2, '& summary': { listStyle: 'none', cursor: 'pointer' }, '& summary::-webkit-details-marker': { display: 'none' } }}>
          <Box component="summary" sx={{ px: 2, height: 38, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Stack direction="row" alignItems="center" spacing={0.75}>
              <ExpandMoreRoundedIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
              <Typography sx={{ color: 'text.secondary', fontSize: 9, letterSpacing: '0.12em', fontWeight: 600 }}>DATA QUALITY · {payload.quality.rawRows} ROWS IN, {payload.quality.keptRows} USED</Typography>
            </Stack>
            <Typography sx={{ color: 'text.secondary', fontSize: 9, letterSpacing: '0.12em', fontWeight: 600 }}>{payload.quality.repairs.length} REPAIRS</Typography>
          </Box>
          <Divider />
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography sx={{ color: 'text.secondary', fontSize: 11 }}>Missing p95, Negative cost, Duplicate row, Name casing, Mislabelled row. Every repair is applied on read, so the raw extract stays untouched.</Typography>
            <Box component="ul" sx={{ m: '8px 0 0', pl: 2.5, color: 'text.secondary', fontSize: 11 }}>
              {payload.quality.repairs.map((repair, index) => <li key={`${repair.kind}-${index}`} style={{ marginTop: 4 }}>{repair.note}</li>)}
            </Box>
          </Box>
        </Box>
        </Box>

        <Box sx={{ minWidth: 0 }}>
        <Card elevation={0} sx={{ border: '1px solid rgba(38,38,35,.16)', borderRadius: 3, overflow: 'hidden' }}>
          <Box sx={{ height: 52, px: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Stack direction="row" alignItems="baseline" spacing={1}>
              <Typography sx={{ fontSize: 14, fontWeight: 600 }}>Services</Typography>
              <Typography sx={{ color: 'text.secondary', fontSize: 11 }}>{payload.services.length} in view</Typography>
            </Stack>
            {payload.filters.service === 'all'
              ? <Typography sx={{ display: { xs: 'none', md: 'block' }, color: 'text.secondary', fontSize: 11 }}>Select a row to focus</Typography>
              : <Button onClick={() => setQuery({ service: '' })} size="small" sx={{ height: 28, border: '1px solid rgba(38,38,35,.16)', borderRadius: 99, color: 'text.primary', fontSize: 11 }}>Clear filter</Button>}
          </Box>
          <Divider />
          {!isMobile && (
            <Box sx={{ px: 2, py: 0.75, display: 'grid', gridTemplateColumns: 'minmax(118px,1.5fr) repeat(4,minmax(54px,.72fr)) 54px', gap: 1, color: 'text.secondary' }}>
              {['Service', 'Requests', 'Error rate', 'p95', 'Cost', 'Trend'].map((heading) => <Typography key={heading} sx={{ fontSize: 10, letterSpacing: '0.14em', textAlign: heading === 'Service' ? 'left' : heading === 'Trend' ? 'center' : 'right', textTransform: 'uppercase', fontWeight: 600 }}>{heading}</Typography>)}
            </Box>
          )}
          {payload.services.length ? payload.services.map((service) => {
            const selected = payload.filters.service === service.service;
            return (
              <Box component="button" key={service.service} onClick={() => setQuery({ service: selected ? '' : service.service })} sx={{
                width: '100%', border: 0, borderTop: '1px solid rgba(38,38,35,.08)', bgcolor: selected ? 'rgba(245,243,237,.8)' : '#fff', color: 'text.primary',
                px: 2, py: { xs: 1, xl: 0.85 }, cursor: 'pointer', textAlign: 'left', display: 'grid',
                gridTemplateColumns: isMobile ? '1fr 1fr' : 'minmax(118px,1.5fr) repeat(4,minmax(54px,.72fr)) 54px', gap: isMobile ? 1.25 : 1,
                alignItems: 'center', position: 'relative',
                '&:hover': { bgcolor: 'rgba(245,243,237,.55)' },
                '&::before': selected ? { content: '""', position: 'absolute', left: 0, top: 8, bottom: 8, width: 2, bgcolor: 'hsl(174 62% 24%)' } : {},
              }}>
                <Box sx={{ minWidth: 0 }}>
                  <Stack direction="row" spacing={0.75} alignItems="center">
                    <Box aria-hidden="true" sx={{ width: 7, height: 7, flex: '0 0 auto', borderRadius: '50%', bgcolor: service.errorRate >= 0.01 || service.p95 >= 500 ? 'hsl(30 88% 40%)' : 'hsl(160 55% 30%)' }} />
                    <Typography noWrap sx={{ fontSize: 12.5, fontWeight: 600 }}>{name(service.service)}</Typography>
                  </Stack>
                  <Typography sx={{ color: 'text.secondary', fontSize: 9.5, mt: 0.2 }}>{service.region || 'Unknown'} · {grouped(service.requests / service.days)} / day</Typography>
                </Box>
                {[
                  { label: 'Requests', value: compact(service.requests) },
                  { label: 'Error rate', value: pct(service.errorRate), color: service.errorRate >= 0.01 ? 'hsl(4 70% 45%)' : service.errorRate >= 0.005 ? 'hsl(30 88% 40%)' : 'text.primary' },
                  { label: 'p95', value: service.p95 == null ? '–' : `${Math.round(service.p95)} ms`, color: service.p95 >= 500 ? 'hsl(30 88% 40%)' : 'text.primary' },
                  { label: 'Cost', value: money(service.cost) },
                ].map((item) => (
                  <Box key={item.label} sx={{ textAlign: isMobile ? 'left' : 'right' }}>
                    {isMobile && <Typography sx={{ color: 'text.secondary', fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase' }}>{item.label}</Typography>}
                    <Typography className="tabular" sx={{ fontSize: 11.5, color: item.color || 'text.primary' }}>{item.value}</Typography>
                  </Box>
                ))}
                {!isMobile && (
                  <ResponsiveContainer width="100%" height={26}>
                    <ComposedChart data={service.series}>
                      <Line type="monotone" dataKey="requests" stroke="hsl(174 62% 24%)" strokeWidth={1.25} dot={false} isAnimationActive={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </Box>
            );
          }) : (
            <Box sx={{ px: 2.5, py: 3 }}>
              <Typography sx={{ color: 'text.secondary', fontSize: 12 }}>No service matches this filter.</Typography>
            </Box>
          )}
        </Card>
        <Typography sx={{ color: 'text.secondary', fontSize: 10, mt: 1 }}>p95 is a request-weighted mean of daily values · Source: service-usage.json</Typography>
        </Box>
        </Box>
        <Typography sx={{ color: 'text.secondary', fontSize: 10, mt: 1.25 }}>30 days × 8 services · day-grained, UTC</Typography>
      </Box>
    </ThemeProvider>
  );
}

export default App;
