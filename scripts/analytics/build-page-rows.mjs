// BUWEB-79: turn the newest pulled server report into the files the private visits page reads.
// Run from the project folder: node scripts/analytics/build-page-rows.mjs --today YYYY-MM-DD
// Options: --reports <dir> (default analytics/reports) · --history <file> (default analytics/state/page-history.json)
//          --out <dir> (default analytics/upload) · --seed <file or folder> (repeatable) · --rebuild-history · --dry-run
// Contract: docs/2026-12-09-session-handoff-weekly-site-traffic.md as changed by its addendum (no prune: every day is kept).
// Writes days, pages, browsers, os, totals, apps, languages (.json) and manifest.json into --out.
// Exit 0 = built (failed parts listed in failedDatasets) · 1 = failed (--out and the history file unchanged).
// Totals only. Every output value is scanned: address-like text, an e-mail address or "://" stops that file.
// --dry-run writes --out as usual but never writes the history file or its .bak.
// Node built-ins only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readReportJson, parseData } from './extract-dashboard-data.mjs';

const here = fileURLToPath(import.meta.url);
const SITE = 'bengusa.pro';
const TOP_N = 8; // browsers and os rows kept, AFTER names are folded and equal rows merged
const REPORT_RE = /^bengusa-(\d{4}-\d{2}-\d{2})\.html$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };

const isDay = (s) => DAY_RE.test(String(s)) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v) => (isNum(v) ? v : null);
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// ---- args -------------------------------------------------------------------------------------------
export function parseArgs(argv) {
  const o = { seeds: [], rebuild: false, dryRun: false };
  const takes = { '--today': 'today', '--reports': 'reports', '--history': 'history', '--out': 'out' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (takes[a] || a === '--seed') {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
      if (a === '--seed') o.seeds.push(v); else o[takes[a]] = v;
    } else if (a === '--rebuild-history') o.rebuild = true;
    else if (a === '--dry-run') o.dryRun = true;
    else throw new Error(`unknown option ${a}`);
  }
  if (!o.today || !isDay(o.today)) throw new Error('--today YYYY-MM-DD is required');
  o.reports = path.resolve(o.reports || path.join('analytics', 'reports'));
  o.history = path.resolve(o.history || path.join('analytics', 'state', 'page-history.json'));
  o.out = path.resolve(o.out || path.join('analytics', 'upload'));
  return o;
}

// ---- names: family plus at most a major version ----------------------------------------------------
export function foldName(s) {
  const n = String(s).replace(/\s+/g, ' ').trim().replace(/(\d+)(?:[._]\d+)+/g, '$1');
  return n || 'Unknown';
}

// Panel rows -> {name, visitors}: fold every name, merge equal names, THEN keep the top rows.
export function foldRows(panelItems, warnings, label) {
  const m = new Map();
  let skipped = 0;
  for (const it of panelItems) {
    try {
      const name = foldName(it.data);
      const v = it.visitors && typeof it.visitors === 'object' ? it.visitors.count : it.visitors;
      m.set(name, (m.get(name) || 0) + (isNum(v) ? v : 0));
    } catch { skipped++; }
  }
  if (skipped) warnings.push(`${label}: ${skipped} row(s) could not be read and were skipped`);
  return [...m].map(([name, visitors]) => ({ name, visitors }))
    .sort((x, y) => y.visitors - x.visitors || x.name.localeCompare(y.name)).slice(0, TOP_N);
}

// ---- output scan ------------------------------------------------------------------------------------
const IPV4 = /(?<![0-9])(?:\d{1,3}\.){3}\d{1,3}(?![0-9])/;
const IPV6 = /(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
// The reason is a fixed phrase. The matched text is never returned or printed.
export function scanValue(v) {
  const stack = [v];
  while (stack.length) {
    const x = stack.pop();
    const texts = typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.keys(x) : [];
    if (x && typeof x === 'object') stack.push(...Object.values(x));
    for (const t of texts) {
      if (IPV4.test(t) || IPV6.test(t)) return 'output scan: address-like text';
      if (EMAIL.test(t)) return 'output scan: e-mail address';
      if (t.includes('://')) return 'output scan: link text';
    }
  }
  return null;
}

// ---- history ----------------------------------------------------------------------------------------
// History file: {site, days: {"YYYY-MM-DD": {visitors, requests, report: "<date of the report that set it>"}}}
// Newer report wins on a day; an older one only fills blanks. A blank (null) never overwrites a number.
// Days are never dropped.
export function mergeDays(history, rows, reportDate) {
  let merged = 0, skipped = 0;
  for (const row of rows) {
    try {
      if (!row || !isDay(row.day)) { skipped++; continue; }
      const inc = { visitors: numOrNull(row.visitors ?? row.visits), requests: numOrNull(row.requests) };
      const cur = history.days[row.day];
      if (!cur) {
        history.days[row.day] = { ...inc, report: reportDate };
      } else if (reportDate >= cur.report) {
        for (const k of ['visitors', 'requests']) if (inc[k] !== null) cur[k] = inc[k];
        cur.report = reportDate;
      } else {
        for (const k of ['visitors', 'requests']) if (cur[k] === null && inc[k] !== null) cur[k] = inc[k];
      }
      merged++;
    } catch { skipped++; }
  }
  return { merged, skipped };
}

function loadHistory(file) {
  const h = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!h || typeof h.days !== 'object' || Array.isArray(h.days)) throw new Error('bad history');
  for (const [day, r] of Object.entries(h.days)) {
    if (!isDay(day) || !r || typeof r !== 'object') throw new Error('bad history');
    r.visitors = numOrNull(r.visitors); r.requests = numOrNull(r.requests);
    if (!isDay(r.report)) r.report = '0000-00-00';
  }
  return { site: SITE, days: h.days };
}

// ---- sources ----------------------------------------------------------------------------------------
function reportsIn(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.map((f) => { const m = REPORT_RE.exec(f); return m && isDay(m[1]) ? { file: path.join(dir, f), date: m[1], kind: 'report' } : null; })
    .filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || a.file.localeCompare(b.file));
}

// A seed is a report file, a JSON file with a days list ({day, visitors|visits, requests}), or a folder of them.
function seedSources(seeds, warnings) {
  const out = [];
  for (const s of seeds) {
    try {
      const p = path.resolve(s);
      const files = fs.statSync(p).isDirectory() ? fs.readdirSync(p).map((f) => path.join(p, f)) : [p];
      for (const f of files) {
        const base = path.basename(f);
        const m = REPORT_RE.exec(base);
        if (m && isDay(m[1])) out.push({ file: f, date: m[1], kind: 'report' });
        else if (/\.json$/i.test(base)) out.push({ file: f, date: null, kind: 'json' });
      }
    } catch { warnings.push(`a seed could not be read and was skipped (${path.basename(String(s))})`); }
  }
  return out;
}

function readSeedJson(src) {
  const j = JSON.parse(fs.readFileSync(src.file, 'utf8'));
  const days = Array.isArray(j) ? j : j && Array.isArray(j.days) ? j.days : null;
  if (!days) throw new Error('no days list');
  const fromSource = j && j.source ? (REPORT_RE.exec(path.basename(String(j.source))) || [])[1] : null;
  const fromName = (/(\d{4}-\d{2}-\d{2})/.exec(path.basename(src.file)) || [])[1];
  const date = [j && j.report, fromSource, fromName].find((d) => d && isDay(d)) || '0000-00-00';
  return { rows: days, date };
}

// A report's per-day rows, read straight from its panel so a missing count stays blank (null), not 0.
// (The extractor's own day list turns a missing count into 0, which would overwrite a saved number.)
export function reportDays(d) {
  const count = (v) => numOrNull(v && typeof v === 'object' ? v.count : v);
  const rows = [];
  for (const it of (d && d.visitors && Array.isArray(d.visitors.data) ? d.visitors.data : [])) {
    try {
      const s = String(it.data);
      rows.push({ day: `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`, visitors: count(it.visitors), requests: count(it.hits) });
    } catch { rows.push(null); } // counted as skipped by mergeDays
  }
  return rows;
}

function windowOf(d, parsed) {
  const iso = (s) => {
    const m = /^(\d{1,2})\/([A-Za-z]{3})\/(\d{4})$/.exec(String(s || ''));
    const day = m && MONTHS[m[2]] ? `${m[3]}-${MONTHS[m[2]]}-${m[1].padStart(2, '0')}` : null;
    return day && isDay(day) ? day : null;
  };
  const g = (d && d.general) || {};
  const ds = parsed.days.map((x) => x.day).filter(isDay).sort();
  return { from: iso(g.start_date) || ds[0] || '', to: iso(g.end_date) || ds[ds.length - 1] || '' };
}

function gapWarnings(days, warnings) {
  const gaps = [];
  for (let i = 1; i < days.length; i++) {
    const next = addDays(days[i - 1], 1);
    if (next !== days[i]) gaps.push(`${next} to ${addDays(days[i], -1)}`);
  }
  if (gaps.length) warnings.push(`no data for ${gaps.length} stretch(es) between the first and last day: ${gaps.slice(0, 10).join(', ')}${gaps.length > 10 ? ', and more' : ''}`);
}

// ---- datasets ---------------------------------------------------------------------------------------
const hasPanel = (d, p) => Boolean(d && d[p] && Array.isArray(d[p].data));

function datasetBuilders(d, parsed, history, warnings) {
  const need = (p) => { if (!hasPanel(d, p)) { const e = new Error('not in report'); e.plain = true; throw e; } };
  return [
    ['days', () => Object.keys(history.days).sort().map((day) => ({ day, visitors: history.days[day].visitors, requests: history.days[day].requests }))],
    ['pages', () => { need('requests'); return parsed.pages.filter((p) => !p.junk).map((p) => ({ page: p.page, views: p.views })); }],
    ['browsers', () => { need('browsers'); return foldRows(d.browsers.data, warnings, 'browsers'); }],
    ['os', () => { need('os'); return foldRows(d.os.data, warnings, 'os'); }],
    ['totals', () => {
      const junk = parsed.pages.find((p) => p.junk);
      return [{
        requests: numOrNull(parsed.summary.requests),
        notFound: numOrNull(parsed.summary.notFound),
        notFoundOtherAddresses: parsed.notFound ? numOrNull(parsed.notFound.otherAddresses) : null,
        rejectedPosts: numOrNull(parsed.summary.rejectedPosts),
        otherRequests: junk ? junk.views : hasPanel(d, 'requests') ? 0 : null,
      }];
    }],
    ['apps', () => { need('requests'); return parsed.apps.map((a) => ({ id: a.id, label: a.label, opens: a.opens, visitors: a.visitors })); }],
    ['languages', () => { need('static_requests'); return parsed.languages.map((l) => ({ code: l.code, language: l.language, visitors: l.visitors, lesson1Loads: l.lesson1Loads })); }],
  ];
}

// ---- build ------------------------------------------------------------------------------------------
export function buildPageRows(argv, log = console.log, err = console.error) {
  let o;
  try { o = parseArgs(argv); } catch (e) { err(`build stopped: ${e.message}`); return 1; }
  const warnings = [];

  // History: the weekly run needs a seeded one; --rebuild-history starts from nothing.
  let history = { site: SITE, days: {} };
  const historyExists = fs.existsSync(o.history);
  if (!o.rebuild) {
    if (!historyExists) { err('build stopped: history not seeded (run once with --rebuild-history)'); return 1; }
    try { history = loadHistory(o.history); } catch { err('build stopped: history file could not be read'); return 1; }
  }

  const reports = reportsIn(o.reports);
  if (!reports.length) { err('build stopped: no report found'); return 1; }
  const newest = reports[reports.length - 1];

  // The newest report must read cleanly: it supplies every window dataset.
  let d, parsed;
  try { d = readReportJson(newest.file); parsed = parseData(d, newest.file); } catch {
    err(`build stopped: newest report could not be read (${path.basename(newest.file)})`); return 1;
  }
  if (parsed.appsFailures.length) warnings.push(`apps/languages: ${parsed.appsFailures.length} row(s) skipped`);
  if (parsed.skippedItems) warnings.push(`report: ${parsed.skippedItems} row(s) skipped`);

  // Merge sources oldest first, so a newer report wins. One bad source never stops the rest.
  const sources = [...(o.rebuild ? reports.slice(0, -1) : []), ...seedSources(o.seeds, warnings)];
  let srcOk = 0, srcFailed = 0, rowsSkipped = 0;
  const loaded = [];
  for (const src of sources) {
    try {
      if (src.kind === 'report') loaded.push({ date: src.date, rows: reportDays(readReportJson(src.file)) });
      else loaded.push(readSeedJson(src));
    } catch { srcFailed++; warnings.push(`source ${path.basename(src.file)} could not be read and was skipped`); }
  }
  loaded.push({ date: newest.date, rows: reportDays(d) });
  loaded.sort((a, b) => a.date.localeCompare(b.date));
  for (const s of loaded) {
    try { const r = mergeDays(history, s.rows, s.date); rowsSkipped += r.skipped; srcOk++; } catch { srcFailed++; }
  }
  if (rowsSkipped) warnings.push(`days: ${rowsSkipped} row(s) skipped (bad day)`);

  const days = Object.keys(history.days).sort();
  gapWarnings(days, warnings);
  const age = Math.round((Date.parse(o.today) - Date.parse(newest.date)) / 86400000);
  if (age > 7) warnings.push(`newest report is ${age} days older than --today`);

  // Build every dataset it can; a failed one is listed and the others still go out.
  const built = [], failedDatasets = [];
  for (const [id, make] of datasetBuilders(d, parsed, history, warnings)) {
    try {
      const rows = make();
      const bad = scanValue(rows);
      if (bad) { failedDatasets.push({ id, reason: bad }); continue; }
      built.push({ id, file: `${id}.json`, rows });
    } catch (e) { failedDatasets.push({ id, reason: e.plain ? e.message : 'build error' }); }
  }

  // Stage every file as a temp first; nothing real changes until all of them are written.
  const temps = [];
  const stage = (target, text) => { const t = `${target}.tmp-${process.pid}`; fs.writeFileSync(t, text); temps.push([t, target]); };
  const dropTemps = () => { for (const [t] of temps) { try { fs.rmSync(t, { force: true }); } catch { /* best effort */ } } };
  try { fs.mkdirSync(o.out, { recursive: true }); } catch { err('build stopped: output folder could not be made'); return 1; }

  const datasets = [];
  for (const b of built) {
    try { stage(path.join(o.out, b.file), JSON.stringify(b.rows, null, 1) + '\n'); datasets.push({ id: b.id, file: b.file, rows: b.rows.length }); }
    catch { failedDatasets.push({ id: b.id, reason: 'write error' }); }
  }
  if (!datasets.length) { dropTemps(); err('build stopped: no dataset could be built'); return 1; }

  const manifest = {
    site: SITE, built: o.today, report: path.basename(newest.file), window: windowOf(d, parsed),
    datasets, failedDatasets,
    history: { first: days[0] || '', last: days[days.length - 1] || '', days: days.length, pruned: 0 },
    warnings,
  };
  if (scanValue(manifest)) { dropTemps(); err('build stopped: manifest failed the output scan'); return 1; }

  try {
    stage(path.join(o.out, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    if (!o.dryRun) {
      fs.mkdirSync(path.dirname(o.history), { recursive: true });
      stage(o.history, JSON.stringify(history, null, 1) + '\n');
    }
  } catch { dropTemps(); err('build stopped: a file could not be written'); return 1; }

  // Commit: one .bak of the old history, then history, data files, and the manifest last.
  try {
    if (!o.dryRun && historyExists) fs.copyFileSync(o.history, `${o.history}.bak`);
    const order = [...temps.filter(([, t]) => t === o.history), ...temps.filter(([, t]) => t !== o.history && path.basename(t) !== 'manifest.json'), ...temps.filter(([, t]) => path.basename(t) === 'manifest.json')];
    for (const [t, target] of order) fs.renameSync(t, target);
  } catch { dropTemps(); err('build stopped: a file could not be moved into place'); return 1; }

  log(`${o.dryRun ? 'dry run (history not written): ' : ''}built ${datasets.length} dataset(s), ${failedDatasets.length} failed; history ${manifest.history.first} to ${manifest.history.last} (${days.length} days); sources merged ${srcOk}, skipped ${srcFailed}; ${warnings.length} warning(s)`);
  return 0;
}

const started = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain = process.platform === 'win32' ? started.toLowerCase() === here.toLowerCase() : started === here;
if (isMain) process.exitCode = buildPageRows(process.argv.slice(2));
