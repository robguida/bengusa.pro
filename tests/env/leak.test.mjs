// BUWEB-84: the repo is public. No server address, server login, key file, key text or local user path
// may sit in a tracked file. Scans every git-tracked text file, collects ALL hits, then fails once.
// The patterns are built from pieces so this file does not flag itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const top = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const OCT = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
// An IPv4 literal: four bounded octets, not part of a longer dotted number or a path number.
const IPV4 = new RegExp(`(?<![\\w.-])${OCT}(?:\\.${OCT}){3}(?![\\w-]|\\.\\d)`, 'g');
// Allowed addresses: this machine, "any", and the three documentation ranges.
const ALLOWED_IP = /^(?:127\.0\.0\.1|0\.0\.0\.0|192\.0\.2\.\d+|198\.51\.100\.\d+|203\.0\.113\.\d+)$/;
const user = 'ec2' + '-user';
const RULES = [
  ['IPv4 address', IPV4, (m) => !ALLOWED_IP.test(m[0])],
  ['server login name', new RegExp(user), () => true],
  ['home folder path', new RegExp('/ho' + 'me/'), () => true],
  ['key file name', new RegExp('\\.pe' + 'm\\b'), (m, line, file) => !(file === '.gitignore' && line.trim() === '*.pe' + 'm')],
  ['private key text', new RegExp('BEGIN .*PRIVATE' + ' KEY'), () => true],
  ['local user folder', new RegExp('Users[\\\\/]rob' + 'gu(?![\\w])', 'i'), () => true],
];
// Files that are not text we scan: lock files (long hashes and versions), images and fonts.
const SKIP = /(?:^|\/)package-lock\.json$|\.(?:png|jpe?g|webp|gif|ico|woff2?|ttf|otf|pdf|zip|gz)$/i;

export function scan(file, text) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const [name, re, keep] of RULES) {
      re.lastIndex = 0;
      for (const m of line.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))) {
        if (keep(m, line, file)) hits.push(`${file}:${i + 1}: ${name}`);
      }
    }
  });
  return hits;
}

test('no server details in any git-tracked text file', () => {
  const r = spawnSync('git', ['-C', top, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, 'git ls-files failed');
  const hits = [];
  for (const rel of r.stdout.split('\0').filter(Boolean)) {
    if (SKIP.test(rel)) continue;
    let buf;
    try { buf = fs.readFileSync(path.join(top, rel)); } catch { continue; } // deleted in the working tree
    if (buf.includes(0)) continue; // binary
    hits.push(...scan(rel, buf.toString('utf8')));
  }
  assert.deepEqual(hits, [], `${hits.length} leak(s) found:\n${hits.join('\n')}`);
});

test('the scanner catches what it should and spares what it should', () => {
  const bad = ['host 8.8.' + '4.4', 'ssh ' + user + '@x', 'cd /ho' + 'me/a', 'k.pe' + 'm', '-----BEGIN RSA PRIVATE' + ' KEY-----', 'C:\\Users\\rob' + 'gu\\x'];
  for (const b of bad) assert.equal(scan('x.txt', b).length, 1, b);
  const good = ['127.0.0.1', '0.0.0.0', '192.0.2.5', '198.51.100.7', '203.0.113.10', 'v1.2.3.4-beta', 'M12.5.5.5.5 0', '300.1.1.1', '1.2.3'];
  for (const g of good) assert.deepEqual(scan('x.txt', g), [], g);
  assert.deepEqual(scan('.gitignore', '*.pe' + 'm'), []);
  assert.equal(scan('other', '*.pe' + 'm').length, 1);
});
