import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from 'crypto';

export interface EncryptedPayload {
  data: string; // base64 ciphertext
  iv: string; // base64 IV
  authTag: string; // base64 auth tag
}

/**
 * Symmetric encryption for secrets at rest (AI provider API keys, etc.).
 *
 * Uses AES-256-GCM with a key derived from SECRETS_ENCRYPTION_KEY. Each
 * encryption call uses a fresh random IV and produces a auth tag, so the
 * same key encrypting the same plaintext yields different ciphertexts.
 */
@Injectable()
export class EncryptionService {
  private readonly logger = new Logger(EncryptionService.name);
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    const secret = config.get<string>('SECRETS_ENCRYPTION_KEY');
    if (!secret || secret === 'change-me-32-byte-hex-key') {
      // In development we allow a deterministic fallback key so the app can
      // boot without configuration. Production must provide a real key.
      this.logger.warn(
        'SECRETS_ENCRYPTION_KEY is unset or using the default value. Generate a real key with `openssl rand -hex 32`.',
      );
      this.key = Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex');
    } else {
      this.key = Buffer.from(secret, 'hex');
    }
    if (this.key.length !== 32) {
      throw new Error('SECRETS_ENCRYPTION_KEY must be 32 bytes (64 hex chars)');
    }
  }

  encrypt(plaintext: string): EncryptedPayload {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      data: encrypted.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
    };
  }

  decrypt(payload: EncryptedPayload): string {
    const iv = Buffer.from(payload.iv, 'base64');
    const authTag = Buffer.from(payload.authTag, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(payload.data, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  /** Produce a masked preview of a secret for display, e.g. "sk-...abcd". */
  mask(secret: string): string {
    if (!secret) return '';
    if (secret.length <= 8) return '****';
    return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
  }

  // Keep the older helper names for readability at call sites.
  encryptSecret = (plaintext: string): EncryptedPayload => this.encrypt(plaintext);
  decryptSecret = (payload: EncryptedPayload): string => this.decrypt(payload);
}
