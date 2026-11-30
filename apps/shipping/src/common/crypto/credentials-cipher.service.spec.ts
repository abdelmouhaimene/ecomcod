import type { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { CredentialsCipher, parseEncryptionKey } from './credentials-cipher.service.js';

function cipherWith(key: string) {
  return new CredentialsCipher({ getOrThrow: () => key } as unknown as ConfigService);
}

describe('CredentialsCipher', () => {
  const key = randomBytes(32).toString('hex');

  it('round-trips credentials', () => {
    const cipher = cipherWith(key);
    const payload = cipher.encrypt({ apiId: '123', apiToken: 'secret' });
    expect(payload).not.toContain('secret');
    expect(cipher.decrypt(payload)).toEqual({ apiId: '123', apiToken: 'secret' });
  });

  it('uses a fresh IV each time', () => {
    const cipher = cipherWith(key);
    expect(cipher.encrypt({ a: 'b' })).not.toBe(cipher.encrypt({ a: 'b' }));
  });

  it('rejects tampered payloads and other keys', () => {
    const payload = cipherWith(key).encrypt({ a: 'b' });
    const parts = payload.split(':');
    parts[3] = Buffer.from('tampered').toString('base64');
    expect(() => cipherWith(key).decrypt(parts.join(':'))).toThrow();
    expect(() => cipherWith(randomBytes(32).toString('hex')).decrypt(payload)).toThrow();
  });

  it('accepts hex or base64 keys of 32 bytes only', () => {
    expect(parseEncryptionKey(randomBytes(32).toString('base64'))).toHaveLength(32);
    expect(() => parseEncryptionKey('short')).toThrow();
  });
});
