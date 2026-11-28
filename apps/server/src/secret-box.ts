/**
 * Encryption at rest for the credentials the server keeps (git tokens, the
 * push webhook secret): AES-256-GCM with a key derived from
 * SECRETS_ENCRYPTION_KEY. Production refuses to start without it.
 */

import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';

const ENCRYPTION_ALGORITHM = 'aes-256-gcm' as const;
const IV_LENGTH = 12; // 96-bit IV recommended for GCM
const AUTH_TAG_LENGTH = 16;

/** Derive a 32-byte key from the configured secret. */
let devKey: Buffer | undefined;

function getEncryptionKey(): Buffer {
  const raw = process.env['SECRETS_ENCRYPTION_KEY'];
  if (raw) return createHash('sha256').update(raw).digest();
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('SECRETS_ENCRYPTION_KEY must be set in production');
  }
  // Outside production: a random per-process key. Secrets stored without a
  // configured key cannot be decrypted after a restart, by design.
  devKey ??= randomBytes(32);
  return devKey;
}

/** Encrypt a plaintext value using AES-256-GCM. Returns base64(iv + ciphertext + authTag). */
export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ENCRYPTION_ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Pack as: iv (12) + ciphertext (variable) + authTag (16)
  return Buffer.concat([iv, encrypted, authTag]).toString('base64');
}

/** Decrypt a value produced by encryptSecret. */
export function decryptSecret(encoded: string): string {
  const key = getEncryptionKey();
  const buf = Buffer.from(encoded, 'base64');
  const iv = buf.subarray(0, IV_LENGTH);
  const authTag = buf.subarray(buf.length - AUTH_TAG_LENGTH);
  const ciphertext = buf.subarray(IV_LENGTH, buf.length - AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

