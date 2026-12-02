import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

/** Parses a 32-byte key given as 64 hex chars or base64. */
export function parseSecretsKey(raw: string): Buffer {
    const trimmed = raw.trim();
    const key = /^[0-9a-f]{64}$/i.test(trimmed) ? Buffer.from(trimmed, 'hex') : Buffer.from(trimmed, 'base64');
    if (key.length !== 32) {
        throw new Error('SECRETS_ENCRYPTION_KEY must be 32 bytes (64 hex chars or base64)');
    }
    return key;
}

/**
 * Encrypts third-party secrets (ad platform tokens) at rest with AES-256-GCM.
 * Stored format: `v1:<iv>:<authTag>:<ciphertext>`, each part base64.
 * The key is optional at boot: features that store secrets answer 503 until it is set.
 */
@Injectable()
export class SecretsCipher {
    private readonly key: Buffer | null;

    constructor(config: ConfigService) {
        const raw = config.get<string>('SECRETS_ENCRYPTION_KEY') ?? '';
        this.key = raw.trim() ? parseSecretsKey(raw) : null;
    }

    get available(): boolean {
        return this.key !== null;
    }

    private requireKey(): Buffer {
        if (!this.key) {
            throw new ServiceUnavailableException('SECRETS_ENCRYPTION_KEY is not configured on the API.');
        }
        return this.key;
    }

    encrypt(value: string): string {
        const iv = randomBytes(12);
        const cipher = createCipheriv(ALGORITHM, this.requireKey(), iv);
        const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
        return [VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64')].join(':');
    }

    decrypt(payload: string): string {
        const [version, iv, tag, ciphertext] = payload.split(':');
        if (version !== VERSION || !iv || !tag || ciphertext === undefined) {
            throw new Error('Unsupported secret payload');
        }
        const decipher = createDecipheriv(ALGORITHM, this.requireKey(), Buffer.from(iv, 'base64'));
        decipher.setAuthTag(Buffer.from(tag, 'base64'));
        return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
    }
}
