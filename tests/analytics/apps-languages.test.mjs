// BUWEB-77: apps and languages rows, from a made-up mini report (synthetic data only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractApps, extractLanguages } from '../../scripts/analytics/apps-languages.mjs';

const report = {
  requests: { data: [
    { data: '/ourusdebt', method: 'GET', hits: 10, visitors: 4 },
    { data: '/ourusdebt', method: 'HEAD', hits: 1, visitors: 1 },
    { data: '/languagebasics/index.html', method: 'GET', hits: 30, visitors: 9 },
    { data: '/languagebasics', method: 'GET', hits: 5, visitors: 3 },
    null, // a bad row: must not stop the rest
    { data: '/languagebasics/privacy.html', method: 'GET', hits: 6, visitors: 2 },
  ] },
  static_requests: { data: [
    { data: '/languagebasics/engine.js', method: 'GET', hits: 12, visitors: 7 },
    { data: '/languagebasics/content/languages.js', method: 'GET', hits: 12, visitors: 7 },
    { data: '/languagebasics/content/sq/lesson-1.js', method: 'GET', hits: 8, visitors: 5 },
    { data: '/languagebasics/content/sq/lesson-2.js', method: 'GET', hits: 3, visitors: 2 },
    { data: '/languagebasics/content/zz/words-1.js', method: 'GET', hits: 4, visitors: 3 },
    { data: '/languagebasics/content/tlh/lesson-1.js?lesson=3', method: 'GET', hits: 2, visitors: 1 },
  ] },
};

test('apps: opens and visitors come out, HEAD ignored, front page visitors not guessed', () => {
  const failures = [];
  const apps = Object.fromEntries(extractApps(report, failures).map((r) => [r.id, r]));
  assert.deepEqual([apps.ourusdebt.opens, apps.ourusdebt.visitors], [10, 4]);
  assert.deepEqual([apps['lb-front'].opens, apps['lb-front'].visitors], [35, null]);
  assert.deepEqual([apps['lb-app'].opens, apps['lb-app'].visitors], [12, 7]);
  assert.deepEqual([apps['lb-privacy'].opens, apps['lb-privacy'].visitors], [6, 2]);
  assert.ok(failures.length > 0); // the bad row was skipped and counted, the other rows still came out
});

test('apps: a number the report cannot give is null, never a guess', () => {
  const apps = Object.fromEntries(extractApps({ requests: { data: [] } }).map((r) => [r.id, r]));
  for (const r of Object.values(apps)) assert.deepEqual([r.opens, r.visitors], [null, null]);
});

test('languages: discovered from the report, unknown code keeps its code, no per-lesson counts', () => {
  const rows = extractLanguages(report);
  assert.deepEqual(rows.map((r) => r.code).sort(), ['sq', 'tlh', 'zz']);
  const by = Object.fromEntries(rows.map((r) => [r.code, r]));
  assert.deepEqual(by.sq, { code: 'sq', language: 'Albanian', visitors: 5, lesson1Loads: 8 });
  assert.deepEqual(by.zz, { code: 'zz', language: 'zz', visitors: 3, lesson1Loads: null });
  assert.equal(by.tlh.lesson1Loads, 2); // query part dropped, not parsed
  assert.deepEqual(Object.keys(by.tlh), ['code', 'language', 'visitors', 'lesson1Loads']);
});

test('languages: an empty report gives an empty list', () => {
  assert.deepEqual(extractLanguages({}), []);
});
