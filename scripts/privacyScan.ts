import crypto from 'node:crypto';

// The public repository must not name the family's private details (the
// school, the children's classes and the like). The deny-list cannot be in the
// repository in plain text either, so scripts/privacy-denylist.sha256 holds
// only SHA-256 hashes of the normalised identifiers, and this scanner hashes
// every token (and every run of two or three adjacent words) of every tracked
// text file and looks for them. More plain values can come from the
// PRIVACY_DENYLIST environment variable (comma separated), e.g. an Actions
// secret. Run by scripts/privacy-scan.ts in CI.
//
// Hashing short values only hides them from casual reading: a two-character
// class code can be found from its hash by trying them all. It keeps them out
// of search results and diffs, which is the point.

// The longest word run that is hashed: a three-word name is caught.
export const MAX_WORDS = 3;
// A token this short is ignored inside a long unbroken run of letters, digits
// and + / = _ (hex ids, base64, minified data), where it is noise.
const SHORT_TOKEN = 3;
const LONG_RUN = 12;

export function normalise(value: string): string {
  return value.normalize('NFC').toLocaleLowerCase('et').trim().replace(/\s+/g, ' ');
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

// Hash list file: one hex hash per line; blank lines and # comments ignored.
export function parseHashList(text: string): Set<string> {
  const hashes = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (!/^[0-9a-f]{64}$/.test(line)) throw new Error(`privacy-denylist: not a SHA-256 hash: "${line.slice(0, 80)}"`);
    hashes.add(line);
  }
  return hashes;
}

// PRIVACY_DENYLIST: plain values, comma separated, hashed like the file's.
export function hashesFromEnv(value: string | undefined): Set<string> {
  const hashes = new Set<string>();
  for (const item of (value ?? '').split(',')) {
    const plain = normalise(item);
    if (plain) hashes.add(sha256(plain));
  }
  return hashes;
}

const WORD = /[\p{L}\p{N}]+/gu;
// Dotted or dashed names: example.edupage.org, 3.a, some-school.
const DOTTED = /[\p{L}\p{N}]+(?:[.-][\p{L}\p{N}]+)+/gu;
const RUN_CHAR = /[A-Za-z0-9+/=_]/;

function runLength(text: string, start: number, end: number): number {
  let left = start;
  let right = end;
  while (left > 0 && RUN_CHAR.test(text[left - 1])) left -= 1;
  while (right < text.length && RUN_CHAR.test(text[right])) right += 1;
  return right - left;
}

// The candidate strings of one line, normalised: words, dotted names, and
// runs of 2..MAX_WORDS adjacent words joined by one space.
export function candidates(line: string): string[] {
  const text = line.normalize('NFC');
  const out: string[] = [];
  const words: string[] = [];
  for (const match of text.matchAll(WORD)) {
    const word = match[0];
    const index = match.index ?? 0;
    words.push(normalise(word));
    if (word.length <= SHORT_TOKEN && runLength(text, index, index + word.length) > LONG_RUN) continue;
    out.push(normalise(word));
  }
  for (let size = 2; size <= MAX_WORDS; size += 1) {
    for (let start = 0; start + size <= words.length; start += 1) out.push(words.slice(start, start + size).join(' '));
  }
  for (const match of text.matchAll(DOTTED)) out.push(normalise(match[0]));
  return out;
}

export type Finding = { line: number; value: string };

// Every denied value in `text`, by line (1-based).
export function findDenied(text: string, denied: ReadonlySet<string>): Finding[] {
  const findings: Finding[] = [];
  if (denied.size === 0) return findings;
  text.split(/\r?\n/).forEach((line, index) => {
    const seen = new Set<string>();
    for (const value of candidates(line)) {
      if (seen.has(value)) continue;
      seen.add(value);
      if (denied.has(sha256(value))) findings.push({ line: index + 1, value });
    }
  });
  return findings;
}

// Files the scan skips: lockfiles, binaries by extension, and the hash list.
const SKIPPED_FILES = new Set(['package-lock.json', 'scripts/privacy-denylist.sha256']);
const BINARY_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|ico|icns|bmp|tiff?|woff2?|ttf|otf|eot|pdf|zip|gz|tgz|br|mp3|mp4|m4a|wav|ogg|webm|mov|sqlite|db|wasm)$/i;

export function isScanned(file: string): boolean {
  return !SKIPPED_FILES.has(file) && !BINARY_EXTENSIONS.test(file);
}

// A NUL byte in the first 8 KB marks a binary file without a known extension.
export function looksBinary(content: Buffer): boolean {
  return content.subarray(0, 8192).includes(0);
}
