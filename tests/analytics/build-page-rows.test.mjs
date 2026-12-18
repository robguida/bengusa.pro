// BUWEB-79: the weekly visits page-row script, fed made-up reports only (no real data, no server).
// Throwaway files go in the project's gitignored sandbox/ folder and are removed afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPageRows, foldName, foldRows, scanValue, mergeDays } from '../../scripts/analytics/build-page-rows.mjs';

const top = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const work = path.join(top, 'sandbox', `tests-build-page-rows-${process.pid}`);
test.after(() => fs.rmSync(work, { recursive: true, force: true }));

let n = 0;
function caseDir() {
  const dir = path.join(work, `case-${++n}`);
  fs.mkdirSync(path.join(dir, 'reports'), { recursive: true });
  return { dir, reports: path.join(dir, 'reports'), history: path.join(dir, 'state', 'page-history.json'), out: path.join(dir, 'out') };
}

const BROWSERS = [{ data: 'Chrome', visitors: 5 }, { data: 'Safari', visitors: 2 }];
const OS = [{ data: 'Windows', visitors: 4 }, { data: 'iOS', visitors: 3 }];
function report(days, { browsers = BROWSERS, os = OS, drop = [] } = {}) {
  const d = {
    general: { start_date: '01/Dec/2026', end_date: '03/Dec/2026', total_requests: 100 },
    visitors: { data: days.map(([day, v, h]) => ({ data: day.replace(/-/g, ''), visitors: v, hits: h })) },
    requests: { data: [
      { data: '/', method: 'GET', hits: 20, visitors: 5 },
      { data: '/privacy/', method: 'GET', hits: 3, visitors: 1 },
      { data: '/wp-login.php', method: 'POST', hits: 7, visitors: 2 },
      { data: '/ourusdebt/', method: 'GET', hits: 4, visitors: 2 },
    ] },
    static_requests: { data: [{ data: '/languagebasics/content/sq/lesson-1.js', method: 'GET', hits: 2, visitors: 1 }] },
    not_found: { data: [{ data: '/404.html', hits: 6 }, { data: '/missing', hits: 2 }] },
    status_codes: { data: [{ data: '4xx Client Errors', hits: 9, items: [{ data: '405 - Method Not Allowed', hits: 3 }] }] },
    browsers: { data: browsers }, os: { data: os },
  };
  for (const k of drop) delete d[k];
  return `<html><script>var json_data=${JSON.stringify(d)};</script></html>`;
}
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
function run(c, extra) {
  const out = [], err = [];
  const code = buildPageRows(['--reports', c.reports, '--history', c.history, '--out', c.out, ...extra], (l) => out.push(l), (l) => err.push(l));
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('rebuild: overlap goes to the newer report, a gap day stays absent and is warned, every file is written', () => {
  const c = caseDir();
  put(path.join(c.reports, 'bengusa-2026-12-01.html'), report([['2026-11-25', 1, 10], ['2026-11-26', 2, 20], ['2026-11-28', 3, 30]]));
  put(path.join(c.reports, 'bengusa-2026-12-03.html'), report([['2026-11-28', 9, 90], ['2026-11-29', 4, 40]]));
  const r = run(c, ['--today', '2026-12-10', '--rebuild-history']);
  assert.equal(r.code, 0, r.err);
  const days = readJson(path.join(c.out, 'days.json'));
  assert.deepEqual(days, [
    { day: '2026-11-25', visitors: 1, requests: 10 },
    { day: '2026-11-26', visitors: 2, requests: 20 },
    { day: '2026-11-28', visitors: 9, requests: 90 },
    { day: '2026-11-29', visitors: 4, requests: 40 },
  ]);
  const m = readJson(path.join(c.out, 'manifest.json'));
  assert.equal(m.site, 'bengusa.pro');
  assert.equal(m.built, '2026-12-10');
  assert.equal(m.report, 'bengusa-2026-12-03.html');
  assert.deepEqual(m.window, { from: '2026-12-01', to: '2026-12-03' });
  assert.deepEqual(m.datasets.map((x) => x.id), ['days', 'pages', 'browsers', 'os', 'totals', 'apps', 'languages']);
  for (const x of m.datasets) { assert.equal(x.file, `${x.id}.json`); assert.ok(fs.existsSync(path.join(c.out, x.file))); }
  assert.deepEqual(m.failedDatasets, []);
  assert.deepEqual(m.history, { first: '2026-11-25', last: '2026-11-29', days: 4, pruned: 0 });
  assert.ok(m.warnings.some((w) => w.includes('2026-11-27 to 2026-11-27')));
  assert.deepEqual(readJson(path.join(c.out, 'pages.json')), [{ page: 'Home', views: 20 }, { page: 'Privacy', views: 3 }]);
  assert.deepEqual(readJson(path.join(c.out, 'totals.json')), [{ requests: 100, notFound: 8, notFoundOtherAddresses: 2, rejectedPosts: 3, otherRequests: 11 }]);
  assert.equal(readJson(path.join(c.out, 'apps.json')).find((a) => a.id === 'ourusdebt').opens, 4);
  assert.deepEqual(readJson(path.join(c.out, 'languages.json')), [{ code: 'sq', language: 'Albanian', visitors: 1, lesson1Loads: 2 }]);
  assert.ok(fs.existsSync(c.history));
});

test('weekly: a blank never overwrites a number, old days are kept (no prune), one .bak is kept', () => {
  const c = caseDir();
  put(c.history, JSON.stringify({ site: 'bengusa.pro', days: {
    '2024-01-01': { visitors: 7, requests: 70, report: '2024-01-02' },
    '2026-11-30': { visitors: 9, requests: 50, report: '2026-12-01' },
    '2026-12-01': { visitors: null, requests: 11, report: '2026-12-02' },
  } }));
  const before = fs.readFileSync(c.history, 'utf8');
  put(path.join(c.reports, 'bengusa-2026-12-03.html'), report([['2026-12-02', 5, 55]]));
  // A newer seed with a blank for 11-30, and an older seed that fills the blank on 12-01 but cannot change a number.
  put(path.join(c.dir, 'newer.json'), JSON.stringify({ report: '2026-12-05', days: [{ day: '2026-11-30', visitors: null, requests: 60 }] }));
  put(path.join(c.dir, 'older.json'), JSON.stringify({ report: '2026-11-01', days: [{ day: '2026-12-01', visitors: 3, requests: 999 }] }));
  const r = run(c, ['--today', '2026-12-10', '--seed', path.join(c.dir, 'newer.json'), '--seed', path.join(c.dir, 'older.json')]);
  assert.equal(r.code, 0, r.err);
  const days = Object.fromEntries(readJson(path.join(c.out, 'days.json')).map((x) => [x.day, x]));
  assert.deepEqual(days['2024-01-01'], { day: '2024-01-01', visitors: 7, requests: 70 }); // nearly 3 years old, still kept
  assert.deepEqual(days['2026-11-30'], { day: '2026-11-30', visitors: 9, requests: 60 });
  assert.deepEqual(days['2026-12-01'], { day: '2026-12-01', visitors: 3, requests: 11 });
  assert.deepEqual(days['2026-12-02'], { day: '2026-12-02', visitors: 5, requests: 55 });
  assert.equal(fs.readFileSync(`${c.history}.bak`, 'utf8'), before);
  assert.equal(readJson(path.join(c.out, 'manifest.json')).history.pruned, 0);
});

test('weekly: a blank count in a newer report keeps the saved number', () => {
  const c = caseDir();
  put(c.history, JSON.stringify({ site: 'bengusa.pro', days: { '2026-11-30': { visitors: 9, requests: 50, report: '2026-12-01' } } }));
  put(path.join(c.reports, 'bengusa-2026-12-03.html'), report([['2026-11-30', null, 70]]));
  assert.equal(run(c, ['--today', '2026-12-10']).code, 0);
  assert.deepEqual(readJson(path.join(c.out, 'days.json')), [{ day: '2026-11-30', visitors: 9, requests: 70 }]);
});

test('mergeDays: newer wins, older only fills blanks, a bad row is skipped and counted', () => {
  const h = { days: { '2026-12-01': { visitors: 1, requests: null, report: '2026-12-02' } } };
  const r = mergeDays(h, [{ day: '2026-12-01', visitors: 8, requests: 4 }, null, { day: 'not-a-day', visitors: 1 }, { day: '2026-12-09', visits: 2, requests: 3 }], '2026-12-01');
  assert.deepEqual(r, { merged: 2, skipped: 2 });
  assert.deepEqual(h.days['2026-12-01'], { visitors: 1, requests: 4, report: '2026-12-02' });
  assert.deepEqual(h.days['2026-12-09'], { visitors: 2, requests: 3, report: '2026-12-01' });
});

test('a failed dataset is listed and the others are still built', () => {
  const c = caseDir();
  put(path.join(c.reports, 'bengusa-2026-12-03.html'), report([['2026-12-02', 5, 55]], {
    browsers: [{ data: 'Chrome', visitors: 5 }, { data: 'odd 2001:db8::5', visitors: 1 }], drop: ['os'],
  }));
  const r = run(c, ['--today', '2026-12-10', '--rebuild-history']);
  assert.equal(r.code, 0, r.err);
  const m = readJson(path.join(c.out, 'manifest.json'));
  assert.deepEqual(m.failedDatasets, [{ id: 'browsers', reason: 'output scan: address-like text' }, { id: 'os', reason: 'not in report' }]);
  assert.deepEqual(m.datasets.map((x) => x.id), ['days', 'pages', 'totals', 'apps', 'languages']);
  assert.ok(!fs.existsSync(path.join(c.out, 'browsers.json')));
  for (const f of fs.readdirSync(c.out)) assert.ok(!fs.readFileSync(path.join(c.out, f), 'utf8').includes('2001:db8'), f);
  assert.ok(!r.out.includes('2001:db8') && !r.err.includes('2001:db8'));
});

test('browser and OS names fold to family plus major version, equal rows merge before the top-8 cut', () => {
  assert.equal(foldName('Chrome 120.0.6099.71'), 'Chrome 120');
  assert.equal(foldName('macOS 10.15.7'), 'macOS 10');
  assert.equal(foldName('Windows NT 10.0'), 'Windows NT 10');
  assert.equal(foldName('Android 14'), 'Android 14');
  assert.equal(foldName('  Safari  '), 'Safari');
  const items = [
    { data: 'Chrome 120.0.1', visitors: 10 }, { data: 'Chrome 120.5', visitors: 10 },
    ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((x) => ({ data: x, visitors: 3 })),
    { data: 'Firefox 1.2', visitors: 2 }, { data: 'Firefox 1.9', visitors: 2 },
  ];
  const warnings = [];
  const rows = foldRows([...items, null], warnings, 'browsers');
  assert.equal(rows.length, 8);
  assert.deepEqual(rows[0], { name: 'Chrome 120', visitors: 20 });
  assert.deepEqual(rows[1], { name: 'Firefox 1', visitors: 4 }); // only makes the cut because it was merged first
  assert.ok(rows.every((x) => !/\d+[._]\d/.test(x.name)));
  assert.equal(warnings.length, 1); // the bad row was skipped and counted, the rest still came out
});

test('output scan refuses address-like text, e-mail addresses and links, in values and keys', () => {
  assert.equal(scanValue([{ name: 'seen from 192.0.2.44' }]), 'output scan: address-like text');
  assert.equal(scanValue([{ name: '2001:db8::1' }]), 'output scan: address-like text');
  assert.equal(scanValue({ 'x 198.51.100.7': 1 }), 'output scan: address-like text');
  assert.equal(scanValue([{ page: 'mail someone@example.com' }]), 'output scan: e-mail address');
  assert.equal(scanValue([{ page: 'https://example.com/a' }]), 'output scan: link text');
  assert.equal(scanValue([{ deep: [{ deeper: 'ftp://x' }] }]), 'output scan: link text');
  assert.equal(scanValue([{ day: '2026-12-01', visitors: 3, name: 'Chrome 120', label: 'Language Basics app loaded (its working files)' }]), null);
  assert.equal(scanValue([{ requests: 1921682001 }]), null); // numbers are counts, not text
});

test('an e-mail address in a report name stops only that dataset', () => {
  const c = caseDir();
  put(path.join(c.reports, 'bengusa-2026-12-03.html'), report([['2026-12-02', 5, 55]], { os: [{ data: 'Windows', visitors: 4 }, { data: 'x someone@example.com', visitors: 1 }] }));
  const r = run(c, ['--today', '2026-12-10', '--rebuild-history']);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(readJson(path.join(c.out, 'manifest.json')).failedDatasets, [{ id: 'os', reason: 'output scan: e-mail address' }]);
});

test('no history and no --rebuild-history: exit 1 "history not seeded", nothing written', () => {
  const c = caseDir();
  put(path.join(c.reports, 'bengusa-2026-12-03.html'), report([['2026-12-02', 5, 55]]));
  const r = run(c, ['--today', '2026-12-10']);
  assert.equal(r.code, 1);
  assert.match(r.err, /history not seeded/);
  assert.ok(!fs.existsSync(c.out));
  assert.ok(!fs.existsSync(c.history));
});

test('exit 1 leaves the output folder and the history unchanged', () => {
  const c = caseDir();
  put(path.join(c.reports, 'bengusa-2026-12-03.html'), report([['2026-12-02', 5, 55]]));
  assert.equal(run(c, ['--today', '2026-12-10', '--rebuild-history']).code, 0);
  const snap = (dir) => Object.fromEntries(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
  const outBefore = snap(c.out), histBefore = fs.readFileSync(c.history, 'utf8');
  put(path.join(c.reports, 'bengusa-2026-12-09.html'), '<html>no data here</html>'); // newest report is broken
  const r = run(c, ['--today', '2026-12-10']);
  assert.equal(r.code, 1);
  assert.match(r.err, /newest report could not be read/);
  assert.deepEqual(snap(c.out), outBefore);
  assert.equal(fs.readFileSync(c.history, 'utf8'), histBefore);
  assert.ok(!fs.existsSync(`${c.history}.bak`));
});

test('rebuild: a broken older report is skipped with a warning and the rest still merge', () => {
  const c = caseDir();
  put(path.join(c.reports, 'bengusa-2026-12-01.html'), '<html>broken</html>');
  put(path.join(c.reports, 'bengusa-2026-12-02.html'), report([['2026-11-30', 2, 20]]));
  put(path.join(c.reports, 'bengusa-2026-12-03.html'), report([['2026-12-02', 5, 55]]));
  const r = run(c, ['--today', '2026-12-10', '--rebuild-history']);
  assert.equal(r.code, 0, r.err);
  const m = readJson(path.join(c.out, 'manifest.json'));
  assert.equal(m.history.days, 2);
  assert.ok(m.warnings.some((w) => w.includes('bengusa-2026-12-01.html could not be read')));
});

test('--dry-run writes the page files but never the history or its .bak', () => {
  const c = caseDir();
  put(path.join(c.reports, 'bengusa-2026-12-03.html'), report([['2026-12-02', 5, 55]]));
  const r = run(c, ['--today', '2026-12-10', '--rebuild-history', '--dry-run']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /dry run/);
  assert.ok(fs.existsSync(path.join(c.out, 'manifest.json')));
  assert.ok(!fs.existsSync(c.history));
  assert.ok(!fs.readdirSync(c.out).some((f) => f.includes('.tmp-')));
});

test('a bad option or a missing --today stops with exit 1', () => {
  const c = caseDir();
  assert.equal(run(c, []).code, 1);
  assert.equal(run(c, ['--today', '2026-02-30']).code, 1);
  assert.equal(run(c, ['--today', '2026-12-10', '--prune']).code, 1);
});
