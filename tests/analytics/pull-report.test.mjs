// BUWEB-79: the pull's safety rules, with fake outside calls (no server, no real key, no real fingerprint file).
// Throwaway files go in the project's gitignored sandbox/ folder and are removed afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { runPull, PINNED_FINGERPRINT, loadConfig } from '../../scripts/analytics/pull-report.mjs';

const top = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const work = path.join(top, 'sandbox', `tests-pull-report-${process.pid}`);
test.after(() => fs.rmSync(work, { recursive: true, force: true }));

let n = 0;
function setup({ key = true, knownHosts = null } = {}) {
  const dir = path.join(work, `case-${++n}`);
  fs.mkdirSync(dir, { recursive: true });
  const o = { key: path.join(dir, 'fake.key'), knownHosts: path.join(dir, 'ssh', 'known_hosts'), reportsDir: path.join(dir, 'reports'),
    host: '192.0.2.5', remote: 'user@192.0.2.5:report.html', today: '2026-12-10' };
  if (key) fs.writeFileSync(o.key, 'not a real key');
  if (knownHosts !== null) { fs.mkdirSync(path.dirname(o.knownHosts), { recursive: true }); fs.writeFileSync(o.knownHosts, knownHosts); }
  return { dir, o };
}
// Fake outside calls: records what was asked for.
function fakeIo({ scan = '192.0.2.5 ssh-ed25519 AAAAfakekey\n', prints = [PINNED_FINGERPRINT], scpStatus = 0 } = {}) {
  const calls = { keyscan: 0, fingerprints: 0, scp: [] };
  return { calls, io: {
    keyscan() { calls.keyscan++; return scan; },
    fingerprints() { calls.fingerprints++; return prints; },
    scp(args) { calls.scp.push(args); return scpStatus; },
  } };
}
function pull(o, io) {
  const out = [], err = [];
  const code = runPull(o, io, (l) => out.push(l), (l) => err.push(l));
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const leftovers = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.includes('.new-')) : [];

test('missing key: exit 1 with a plain line on stderr, nothing else runs', () => {
  const { o } = setup({ key: false });
  const f = fakeIo();
  const r = pull(o, f.io);
  assert.equal(r.code, 1);
  assert.match(r.err, /key file not found/);
  assert.equal(r.out, '');
  assert.deepEqual([f.calls.keyscan, f.calls.scp.length], [0, 0]);
});

test('fingerprint file missing and the server key does not match the pin: stop, nothing written, no copy', () => {
  const { o } = setup();
  const f = fakeIo({ prints: ['SHA256:someOtherKeyAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'] });
  const r = pull(o, f.io);
  assert.equal(r.code, 1);
  assert.match(r.err, /server fingerprint changed/);
  assert.ok(!fs.existsSync(o.knownHosts));
  assert.deepEqual(leftovers(path.dirname(o.knownHosts)), []);
  assert.equal(f.calls.scp.length, 0);
});

test('fingerprint file missing and the server key matches the pin: re-made, then the copy runs strict', () => {
  const { o } = setup();
  const f = fakeIo();
  const r = pull(o, f.io);
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /fingerprint file re-made \(pinned match\)/);
  assert.ok(fs.statSync(o.knownHosts).size > 0);
  assert.deepEqual(leftovers(path.dirname(o.knownHosts)), []);
  const args = f.calls.scp[0];
  assert.ok(args.includes('StrictHostKeyChecking=yes'));
  assert.ok(args.includes('BatchMode=yes'));
  assert.ok(args.includes(`UserKnownHostsFile=${o.knownHosts}`));
  assert.equal(args[args.length - 1], path.join(o.reportsDir, 'bengusa-2026-12-10.html'));
});

test('an empty (0-byte) fingerprint file counts as missing and is re-made only on a pinned match', () => {
  const { o } = setup({ knownHosts: '' });
  const f = fakeIo();
  assert.equal(pull(o, f.io).code, 0);
  assert.equal(f.calls.keyscan, 1);
  assert.ok(fs.statSync(o.knownHosts).size > 0);

  const s2 = setup({ knownHosts: '' });
  const f2 = fakeIo({ prints: [] });
  assert.equal(pull(s2.o, f2.io).code, 1);
  assert.equal(fs.statSync(s2.o.knownHosts).size, 0);
});

test('the server gives nothing back: stop, nothing written', () => {
  const { o } = setup();
  const f = fakeIo({ scan: '' });
  const r = pull(o, f.io);
  assert.equal(r.code, 1);
  assert.match(r.err, /could not read the server fingerprint/);
  assert.ok(!fs.existsSync(o.knownHosts));
});

test('an existing fingerprint file is never re-made, even when the copy fails', () => {
  const { o } = setup({ knownHosts: 'existing line\n' });
  const f = fakeIo({ scpStatus: 255 });
  const r = pull(o, f.io);
  assert.equal(r.code, 1);
  assert.match(r.err, /pull failed \(scp exit 255\)/);
  assert.equal(f.calls.keyscan, 0);
  assert.equal(fs.readFileSync(o.knownHosts, 'utf8'), 'existing line\n');
});

// BUWEB-84: the settings file. Made-up values only; no server is contacted.
function confFile(text, where = os.tmpdir()) {
  const f = path.join(where, `pull-conf-${process.pid}-${++n}.env`);
  fs.mkdirSync(where, { recursive: true });
  fs.writeFileSync(f, text);
  test.after(() => fs.rmSync(f, { force: true }));
  return f;
}
const GOOD = 'HOST=192.0.2.5\nSSH_USER=someone\nKEY=/k/example\nREMOTE_PATH=r/totals.html\n';
const noTrack = () => false;

test('settings file inside the repo is refused', () => {
  const f = confFile(GOOD, work);
  const r = loadConfig({ BENGUSA_PULL_CONF: f }, noTrack);
  assert.match(r.error, /inside the repo/);
  assert.match(r.error, /config[\\/]bengusa/);
});

test('settings file tracked by git is refused', () => {
  const f = confFile(GOOD);
  assert.match(loadConfig({ BENGUSA_PULL_CONF: f }, () => true).error, /tracked by git/);
});

test('an empty required value is refused, naming the key and not the value', () => {
  const f = confFile(GOOD.replace('SSH_USER=someone', 'SSH_USER='));
  const r = loadConfig({ BENGUSA_PULL_CONF: f }, noTrack);
  assert.match(r.error, /empty value.*SSH_USER/);
  assert.ok(!r.error.includes('192.0.2.5'));
});

test('a missing settings file points at the default path and the example', () => {
  const r = loadConfig({ BENGUSA_PULL_CONF: path.join(os.tmpdir(), 'no-such-pull-conf.env') }, noTrack);
  assert.match(r.error, /not found/);
  assert.match(r.error, /pull-report\.env\.example/);
});

test('a good settings file loads; known_hosts defaults to beside it', () => {
  const f = confFile(GOOD);
  const r = loadConfig({ BENGUSA_PULL_CONF: f }, noTrack);
  assert.equal(r.error, undefined);
  assert.equal(r.options.remote, 'someone@192.0.2.5:r/totals.html');
  assert.equal(r.options.knownHosts, path.join(path.dirname(f), 'known_hosts'));
});
