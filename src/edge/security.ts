/**
 * Cryptographic primitives matching Healthcare Storage Security (Page 3):
 * 1. Deterministic Pseudonymization (SHA-256 salted patient coding)
 * 2. AES-256-GCM Authenticated Encryption & Tamper Detection (InvalidTag)
 * 3. Paillier Additive Homomorphic Encryption (Public-key cloud summation)
 */

const subtleCrypto: SubtleCrypto = globalThis.crypto.subtle;

export async function pseudonymizePatientId(
  patientId: string,
  salt: string = '23CIT73-EDGE-SALT-V1'
): Promise<string> {
  const encoded = new TextEncoder().encode(`${salt}:${patientId}`);
  const digest = await subtleCrypto.digest('SHA-256', encoded);
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 6)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return `PID-${hex}`;
}

export interface EncryptedSqliteRow {
  id: number;
  pseudonymId: string;
  deviceType: string;
  timestamp: string;
  ivHex: string;
  ciphertextHex: string;
  plaintextPreview: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function generateAes256Key(): Promise<CryptoKey> {
  return subtleCrypto.generateKey(
    {name: 'AES-GCM', length: 256},
    true,
    ['encrypt', 'decrypt']
  );
}

export async function encryptAesGcm(
  key: CryptoKey,
  payload: object
): Promise<{ivHex: string; ciphertextHex: string}> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await subtleCrypto.encrypt({name: 'AES-GCM', iv}, key, data);
  return {
    ivHex: bytesToHex(iv),
    ciphertextHex: bytesToHex(new Uint8Array(encrypted)),
  };
}

export async function decryptAesGcm(
  key: CryptoKey,
  ivHex: string,
  ciphertextHex: string
): Promise<string> {
  const iv = hexToBytes(ivHex);
  const ciphertext = hexToBytes(ciphertextHex);
  const ivCopy = new Uint8Array(iv.length);
  ivCopy.set(iv);
  const cipherCopy = new Uint8Array(ciphertext.length);
  cipherCopy.set(ciphertext);
  try {
    const decrypted = await subtleCrypto.decrypt(
      {name: 'AES-GCM', iv: ivCopy},
      key,
      cipherCopy
    );
    return new TextDecoder().decode(decrypted);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`InvalidTag: AES-GCM authentication tag verification failed (${message || 'tampered ciphertext'})`);
  }
}

export function flipOneByteInHex(hex: string, byteOffset: number = 4): string {
  const bytes = hexToBytes(hex);
  const idx = Math.min(bytes.length - 1, Math.max(0, byteOffset));
  bytes[idx] = bytes[idx] ^ 0xff;
  return bytesToHex(bytes);
}

// --- BigInt Paillier Homomorphic Cryptosystem (Public key cloud sum, Private key decrypt) ---

export interface PaillierPublicKey {
  n: bigint;
  n2: bigint;
  g: bigint;
}

export interface PaillierPrivateKey {
  lambda: bigint;
  mu: bigint;
}

export interface PaillierKeyPair {
  publicKey: PaillierPublicKey;
  privateKey: PaillierPrivateKey;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a;
  let y = b;
  while (y !== 0n) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

function lcm(a: bigint, b: bigint): bigint {
  return (a * b) / gcd(a, b);
}

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    e >>= 1n;
    b = (b * b) % mod;
  }
  return result;
}

function modInverse(a: bigint, m: bigint): bigint {
  let m0 = m;
  let y = 0n;
  let x = 1n;
  let aa = a;
  let mm = m;
  if (mm === 1n) return 0n;
  while (aa > 1n) {
    const q = aa / mm;
    let t = mm;
    mm = aa % mm;
    aa = t;
    t = y;
    y = x - q * y;
    x = t;
  }
  if (x < 0n) x += m0;
  return x;
}

/**
 * Creates a deterministic teaching-grade 64-bit Paillier keypair using distinct large primes
 * so BigInt modular arithmetic executes instantaneously in-browser and supports integer sums.
 */
export function createPaillierKeyPair(): PaillierKeyPair {
  const p = 1000000007n;
  const q = 1000000009n;
  const n = p * q;
  const n2 = n * n;
  const g = n + 1n;
  const lambda = lcm(p - 1n, q - 1n);

  // L(u) = (u - 1) / n. For g = n + 1, L(g^lambda mod n^2) = lambda mod n.
  const u = modPow(g, lambda, n2);
  const lVal = (u - 1n) / n;
  const mu = modInverse(lVal, n);

  return {
    publicKey: {n, n2, g},
    privateKey: {lambda, mu},
  };
}

export function paillierEncrypt(
  publicKey: PaillierPublicKey,
  plaintextInt: number,
  randomNonce?: bigint
): bigint {
  const m = BigInt(Math.max(0, Math.round(plaintextInt)));
  // Pick a deterministic-safe or random coprime r in (1, n)
  let r = randomNonce ?? BigInt(Math.floor(Math.random() * 900000000) + 17);
  while (gcd(r, publicKey.n) !== 1n) {
    r += 1n;
  }
  const gm = (1n + m * publicKey.n) % publicKey.n2; // (1 + n)^m mod n^2 = (1 + m*n) mod n^2
  const rn = modPow(r, publicKey.n, publicKey.n2);
  return (gm * rn) % publicKey.n2;
}

export function paillierHomomorphicAdd(
  publicKey: PaillierPublicKey,
  c1: bigint,
  c2: bigint
): bigint {
  return (c1 * c2) % publicKey.n2;
}

export function paillierDecrypt(
  publicKey: PaillierPublicKey,
  privateKey: PaillierPrivateKey,
  ciphertext: bigint
): number {
  const u = modPow(ciphertext, privateKey.lambda, publicKey.n2);
  const lVal = (u - 1n) / publicKey.n;
  const m = (lVal * privateKey.mu) % publicKey.n;
  return Number(m);
}
