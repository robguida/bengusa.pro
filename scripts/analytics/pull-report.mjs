// BUWEB-130: copy the box's daily visit report to this PC as analytics/reports/bengusa-YYYY-MM-DD.html.
// Run: node scripts/analytics/pull-report.mjs   (W: must be mounted for the key). Node built-ins only.
// BUWEB-79 (security review of the weekly run, 2026-12-09):
//  - A missing key is a failure: one plain line on stderr, exit 1 (it used to exit 0, which read as success).
//  - The server-fingerprint file lives in the project: analytics/ssh/known_hosts (gitignored).
//    It is re-made ONLY when it is missing (or empty) AND the key the server shows matches the pinned
//    fingerprint below. No match = stop, exit 1, nothing written. A failed copy never re-makes or deletes it.
//    StrictHostKeyChecking stays yes. A real server rebuild: check the new fingerprint through the Lightsail
//    console, then update PINNED_FINGERPRINT here. Never update it from the network alone.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(import.meta.url);
const top = path.resolve(path.dirname(here), '..', '..');

export const PINNED_FINGERPRINT = 'SHA256:s5RP059OhwGpgO6/X2AzErzCcSpbxVZB6iDt96H3iQk';
const HOST = '23.23.95.201';
const DEFAULTS = {
  key: 'W:/keys/RobGuida/LightsailDefaultKey-us-east-1.pem',
  knownHosts: path.join(top, 'analytics', 'ssh', 'known_hosts'),
  reportsDir: path.join(top, 'analytics', 'reports'),
  remote: `ec2-user@${HOST}:bengusa-corp-site/counts/totals-latest.html`,
  host: HOST,
  pin: PINNED_FINGERPRINT,
};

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
  if (!fs.existsSync(o.key)) { err('pull stopped: key file not found (is W: mounted?)'); return 1; }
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
if (isMain) process.exit(runPull());
