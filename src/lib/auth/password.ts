import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';

const VERSION = 1;
const KEY_LENGTH = 32;
const N = 16_384;
const R = 8;
const P = 1;
const SCRYPT_OPTIONS = { N, r: R, p: P, maxmem: 64 * 1024 * 1024 };

export function hashSecret(secret: string, salt = randomBytes(16)) {
  if (typeof secret !== 'string' || secret.length < 4 || secret.length > 1024) {
    throw new Error('Secret must contain between 4 and 1024 characters.');
  }
  const derived = scryptSync(secret, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return `scrypt$v=${VERSION}$N=${N},r=${R},p=${P}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export function isScryptHash(value: unknown): value is string {
  return typeof value === 'string' && /^scrypt\$v=1\$N=\d+,r=\d+,p=\d+\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/.test(value);
}

function parseHash(secret: string, encoded: string) {
  if (!isScryptHash(encoded) || typeof secret !== 'string' || secret.length > 1024) return null;
  const [, versionPart, paramsPart, saltPart, hashPart] = encoded.split('$');
  if (versionPart !== `v=${VERSION}`) return null;
  const params = Object.fromEntries(paramsPart.split(',').map((entry) => entry.split('=')));
  if (Number(params.N) !== N || Number(params.r) !== R || Number(params.p) !== P) return null;
  return { salt: Buffer.from(saltPart, 'base64url'), expected: Buffer.from(hashPart, 'base64url') };
}

export function verifySecretHash(secret: string, encoded: string) {
  const parsed = parseHash(secret, encoded);
  if (!parsed) return false;
  try {
    const actual = scryptSync(secret, parsed.salt, parsed.expected.length, SCRYPT_OPTIONS);
    return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected);
  } catch {
    return false;
  }
}

// The same check off the event loop (audit 4.12 #30). scryptSync takes 30-60 ms
// of the only JavaScript thread, so a burst of sign-in guesses froze the app
// for both children; the callback form runs in libuv's thread pool. Every
// sign-in route uses this one.
export function verifySecretHashAsync(secret: string, encoded: string): Promise<boolean> {
  const parsed = parseHash(secret, encoded);
  if (!parsed) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      scrypt(secret, parsed.salt, parsed.expected.length, SCRYPT_OPTIONS, (error, actual) => {
        resolve(!error && actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected));
      });
    } catch {
      resolve(false);
    }
  });
}
