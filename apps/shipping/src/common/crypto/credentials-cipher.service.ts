import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

/** Parses a 32-byte key given as 64 hex chars or base64. */
export function parseEncryptionKey(raw: string): Buffer {
  const trimmed = raw.trim();
  const key = /^[0-9a-f]{64}$/i.test(trimmed)
    ? Buffer.from(trimmed, 'hex')
    : Buffer.from(trimmed, 'base64');
  if (key.length !== 32) {
    throw new Error('CREDENTIALS_ENCRYPTION_KEY must be 32 bytes (64 hex chars or base64)');
  }
  return key;
}

/**
 * Encrypts carrier credentials at rest with AES-256-GCM.
 * Stored format: `v1:<iv>:<authTag>:<ciphertext>`, each part base64.
 */
@Injectable()
export class CredentialsCipher {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    this.key = parseEncryptionKey(config.getOrThrow<string>('CREDENTIALS_ENCRYPTION_KEY'));
  }

  encrypt(values: Record<string, string>): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(values), 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv, tag, ciphertext].map((part) =>
      typeof part === 'string' ? part : part.toString('base64'),
    ).join(':');
  }

  decrypt(payload: string): Record<string, string> {
    const [version, iv, tag, ciphertext] = payload.split(':');
    if (version !== VERSION || !iv || !tag || ciphertext === undefined) {
      throw new Error('Unsupported credentials payload');
    }
    const decipher = createDecipheriv(ALGORITHM, this.key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    return JSON.parse(plain) as Record<string, string>;
  }
}
