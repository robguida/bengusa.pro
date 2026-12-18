// BUWEB-77: the two apps and the Language Basics language split, from one pulled server report's panels.
// Pure functions (no file access) so tests can feed made-up data. Totals only: no addresses, browser
// strings or referrers are returned. The "?lesson=" part of an address is never read (Rob, 2026-12-09).
const LANGUAGE_NAMES = { sq: 'Albanian', tlh: 'Klingon', bn: 'Bengali', ja: 'Japanese', es: 'Spanish', sv: 'Swedish', de: 'German', fr: 'French' };
const LB = '/languagebasics';
const num = (v) => (v && typeof v === 'object' ? v.count : v) || 0;
const items = (d, p) => (d && d[p] && d[p].data) || [];
const pathOf = (it) => String(it.data).split('?')[0];
const isGet = (it) => String(it.method || 'GET').toUpperCase() === 'GET';

// rows: GET items of `panel` whose address (query dropped) is in `paths` -> {opens, visitors} or null if none.
// Visitors are only given when exactly one address matches (summing per-address visitors would count a person twice).
function pick(d, panel, paths, failures, withVisitors) {
  let hits = 0, vis = 0, matched = 0;
  for (const it of items(d, panel)) {
    try {
      if (isGet(it) && paths.includes(pathOf(it).toLowerCase())) { hits += num(it.hits); vis += num(it.visitors); matched++; }
    } catch { failures.push({ where: panel, reason: 'unreadable row' }); }
  }
  if (!matched) return { opens: null, visitors: null };
  return { opens: hits, visitors: withVisitors && matched === 1 ? vis : null };
}

export function extractApps(d, failures = []) {
  const usDebt = pick(d, 'requests', ['/ourusdebt', '/ourusdebt/', '/ourusdebt/index.html'], failures, true);
  const front = pick(d, 'requests', [LB, LB + '/', LB + '/index.html'], failures, false);
  const loaded = pick(d, 'static_requests', [LB + '/engine.js'], failures, true);
  const privacy = pick(d, 'requests', [LB + '/privacy.html', LB + '/privacy', LB + '/privacy/'], failures, true);
  return [
    { id: 'ourusdebt', label: 'Our U.S. Debt opened', ...usDebt },
    { id: 'lb-front', label: 'Language Basics front page opened', ...front },
    { id: 'lb-app', label: 'Language Basics app loaded (its working files)', ...loaded },
    { id: 'lb-privacy', label: 'Language Basics privacy page', ...privacy },
  ];
}

export function extractLanguages(d, failures = []) {
  const langs = {};
  const re = new RegExp('^' + LB + '/content/([a-z0-9-]+)/(.+)$', 'i');
  for (const it of items(d, 'static_requests')) {
    try {
      if (!isGet(it)) continue;
      const m = re.exec(pathOf(it));
      if (!m) continue;
      const code = m[1].toLowerCase();
      const L = (langs[code] = langs[code] || { maxVisitors: 0, lesson1: null });
      L.maxVisitors = Math.max(L.maxVisitors, num(it.visitors));
      if (m[2].toLowerCase() === 'lesson-1.js') L.lesson1 = { hits: num(it.hits), visitors: num(it.visitors) };
    } catch { failures.push({ where: 'static_requests', reason: 'unreadable row' }); }
  }
  return Object.keys(langs).sort().map((code) => ({
    code,
    language: LANGUAGE_NAMES[code] || code,
    visitors: langs[code].lesson1 ? langs[code].lesson1.visitors : langs[code].maxVisitors,
    lesson1Loads: langs[code].lesson1 ? langs[code].lesson1.hits : null,
  })).sort((a, b) => b.visitors - a.visitors);
}
