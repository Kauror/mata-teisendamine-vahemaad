import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findDenied, hashesFromEnv, isScanned, looksBinary, parseHashList } from './privacyScan';

// Fails when a tracked file names a deny-listed private identifier (see
// scripts/privacyScan.ts). Usage: tsx scripts/privacy-scan.ts
// Extra values: PRIVACY_DENYLIST="value one,value two".

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const denied = new Set([
  ...parseHashList(fs.readFileSync(path.join(root, 'scripts', 'privacy-denylist.sha256'), 'utf8')),
  ...hashesFromEnv(process.env.PRIVACY_DENYLIST)
]);
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  .split('\0')
  .filter((file) => file && isScanned(file));

let scanned = 0;
let found = 0;
for (const file of files) {
  const full = path.join(root, file);
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) continue;
  const content = fs.readFileSync(full);
  if (looksBinary(content)) continue;
  scanned += 1;
  for (const finding of findDenied(content.toString('utf8'), denied)) {
    found += 1;
    console.error(`${file}:${finding.line}: deny-listed identifier "${finding.value}"`);
  }
}

if (found > 0) {
  console.error(`\nPrivacy scan: ${found} deny-listed identifier(s) in tracked files. Replace them with made-up values;`
    + ' the real ones belong in the server\'s config (docs/unraid-cloudflare.md).');
  process.exit(1);
}
console.log(`Privacy scan: ${scanned} tracked text files, ${denied.size} deny-listed hashes, nothing found.`);
