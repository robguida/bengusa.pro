// BUWEB-130: copy the box's daily visit report to this PC as analytics/reports/bengusa-YYYY-MM-DD.html.
// Run: node scripts/analytics/pull-report.mjs   (the key drive must be mounted). Node built-ins only.
// Check the settings without connecting: node scripts/analytics/pull-report.mjs --check-config
// BUWEB-84: the server address, login name, key path and on-box path are NOT in this repo.
//  They live in a settings file outside it: ~/.config/bengusa/pull-report.env
//  (Windows: %USERPROFILE%\.config\bengusa\pull-report.env). BENGUSA_PULL_CONF names another file.
//  Template: scripts/analytics/pull-report.env.example.
//  The pull refuses to run if a required value is empty, if the file is inside the repo, or if git tracks it.
// BUWEB-79 (security review of the weekly run, 2026-12-09):
//  - A missing key is a failure: one plain line on stderr, exit 1 (it used to exit 0, which read as success).
//  - The server-fingerprint file (known_hosts) sits beside the settings file, outside the repo.
//    It is re-made ONLY when it is missing (or empty) AND the key the server shows matches the pinned
//    fingerprint below. No match = stop, exit 1, nothing written. A failed copy never re-makes or deletes it.
//    StrictHostKeyChecking stays yes. A real server rebuild: check the new fingerprint through the Lightsail
//    console, then update PINNED_FINGERPRINT here. Never update it from the network alone.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(import.meta.url);
const top = path.resolve(path.dirname(here), '..', '..');

export const PINNED_FINGERPRINT = 'SHA256:s5RP059OhwGpgO6/X2AzErzCcSpbxVZB6iDt96H3iQk';
export const REQUIRED_KEYS = ['HOST', 'SSH_USER', 'KEY', 'REMOTE_PATH'];
const DEFAULTS = {
  reportsDir: path.join(top, 'analytics', 'reports'),
  pin: PINNED_FINGERPRINT,
};
const SHOWN_DEFAULT = process.platform === 'win32'
  ? '%USERPROFILE%\\.config\\bengusa\\pull-report.env'
  : '~/.config/bengusa/pull-report.env';

export function defaultConfigPath() {
  return path.join(os.homedir(), '.config', 'bengusa', 'pull-report.env');
}

const norm = (p) => { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
export function isInside(file, dir) {
  const f = norm(file), d = norm(dir);
  return f === d || f.startsWith(d.endsWith(path.sep) ? d : d + path.sep);
}
function isTracked(file) {
  try {
    const r = spawnSync('git', ['-C', top, 'ls-files', '--error-unmatch', '--', path.resolve(file)], { stdio: 'ignore' });
    return r.status === 0;
  } catch { return false; }
}
export function parseEnv(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

// Reads the settings file. Returns { options, set } for runPull, or { error } with one plain line.
export function loadConfig(env = process.env, tracked = isTracked) {
  const given = env.BENGUSA_PULL_CONF && env.BENGUSA_PULL_CONF.trim();
  const file = path.resolve(given || defaultConfigPath());
  const shown = given ? 'the file named in BENGUSA_PULL_CONF' : SHOWN_DEFAULT;
  if (isInside(file, top)) return { error: `pull stopped: settings file is inside the repo. Keep it outside, default ${SHOWN_DEFAULT}` };
  if (tracked(file)) return { error: 'pull stopped: settings file is tracked by git' };
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch {
    return { error: `pull stopped: settings file not found (${shown}). Copy scripts/analytics/pull-report.env.example there and fill it in.` };
  }
  const c = parseEnv(text);
  const empty = REQUIRED_KEYS.filter((k) => !c[k]);
  if (empty.length) return { error: `pull stopped: empty value in ${shown}: ${empty.join(', ')}. See scripts/analytics/pull-report.env.example.` };
  const options = {
    key: c.KEY,
    knownHosts: c.KNOWN_HOSTS || path.join(path.dirname(file), 'known_hosts'),
    host: c.HOST,
    remote: `${c.SSH_USER}@${c.HOST}:${c.REMOTE_PATH}`,
  };
  if (c.REPORTS_DIR) options.reportsDir = c.REPORTS_DIR;
  const set = REQUIRED_KEYS.concat(['KNOWN_HOSTS', 'REPORTS_DIR']).filter((k) => c[k]);
  return { options, set };
}

// The real outside calls. Tests pass fakes for these three; nothing else touches the network.
const realIo = {
  // The server's ed25519 host key line(s), as text. Empty text = nothing came back.
  keyscan(host) {
    const r = spawnSync('ssh-keyscan', ['-t', 'ed25519', host], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return r.status === 0 ? String(r.stdout || '') : '';
  },
  // The SHA256 fingerprints in a known-hosts file (public values, never the file text).
  fingerprints(file) {
    const r = spawnSync('ssh-keygen', ['-l', '-E', 'sha256', '-f', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    if (r.status !== 0) return [];
    return String(r.stdout || '').split(/\r?\n/).map((l) => (l.match(/\bSHA256:[A-Za-z0-9+/=]+/) || [])[0]).filter(Boolean);
  },
  scp(args) {
    const r = spawnSync('scp', args, { stdio: ['ignore', 'inherit', 'inherit'] });
    return r.status;
  },
};

const isMissing = (file) => { try { return fs.statSync(file).size === 0; } catch { return true; } };

// Re-make the fingerprint file only if missing/empty and the server's key matches the pin.
// Returns null when the file is ready, or the plain error line when the pull must stop.
export function ensureKnownHosts(o, io, err) {
  if (!isMissing(o.knownHosts)) return null; // present: never touched, whatever happens later
  fs.mkdirSync(path.dirname(o.knownHosts), { recursive: true });
  const tmp = `${o.knownHosts}.new-${process.pid}`;
  try {
    const text = io.keyscan(o.host);
    if (!text.trim()) return 'pull stopped: could not read the server fingerprint';
    fs.writeFileSync(tmp, text);
    const got = io.fingerprints(tmp);
    if (!got.length || got.some((f) => f !== o.pin)) return 'pull stopped: server fingerprint changed (not the pinned one)';
    fs.renameSync(tmp, o.knownHosts);
    err('fingerprint file re-made (pinned match)');
    return null;
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* temp already gone */ }
  }
}

// One pull. Returns the exit code; prints only plain lines (never the key or fingerprint-file text).
export function runPull(options = {}, io = realIo, log = console.log, err = console.error) {
  const o = { ...DEFAULTS, ...options };
  if (!o.key || !o.host || !o.remote || !o.knownHosts) { err('pull stopped: settings missing'); return 1; }
  if (!fs.existsSync(o.key)) { err('pull stopped: key file not found (is the key drive mounted?)'); return 1; }
  const stop = ensureKnownHosts(o, io, err);
  if (stop) { err(stop); return 1; }
  fs.mkdirSync(o.reportsDir, { recursive: true });
  const dest = path.join(o.reportsDir, `bengusa-${(o.today || new Date().toISOString().slice(0, 10))}.html`);
  const status = io.scp(['-i', o.key, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${o.knownHosts}`, o.remote, dest]);
  if (status !== 0) { err('pull failed (scp exit ' + status + ')'); return 1; }
  log('saved ' + dest);
  return 0;
}

const started = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain = process.platform === 'win32' ? started.toLowerCase() === here.toLowerCase() : started === here;
if (isMain) {
  const cfg = loadConfig();
  if (cfg.error) { console.error(cfg.error); process.exit(1); }
  if (process.argv.includes('--check-config')) { console.log('config ok; keys set: ' + cfg.set.join(', ')); process.exit(0); }
  process.exit(runPull(cfg.options));
}
