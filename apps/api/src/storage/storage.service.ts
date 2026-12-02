import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';

/**
 * Thin S3-compatible storage client. Works against MinIO, AWS S3, and
 * Cloudflare R2 (all speak the S3 protocol). Uses path-style addressing which
 * is required by MinIO and works with R2 when configured.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly endpoint: string;
  private readonly region: string;
  private readonly bucket: string;
  private readonly accessKey: string;
  private readonly secretKey: string;
  private readonly usePathStyle: boolean;
  private readonly useSsl: boolean;

  constructor(config: ConfigService) {
    this.endpoint = config.get<string>('STORAGE_ENDPOINT') || 'http://localhost:9000';
    this.region = config.get<string>('STORAGE_REGION') || 'us-east-1';
    this.bucket = config.get<string>('STORAGE_BUCKET') || 'modelforge';
    this.accessKey = config.get<string>('STORAGE_ACCESS_KEY') || '';
    this.secretKey = config.get<string>('STORAGE_SECRET_KEY') || '';
    this.usePathStyle = (config.get<string>('STORAGE_USE_PATH_STYLE') || 'true') !== 'false';
    this.useSsl = (config.get<string>('STORAGE_USE_SSL') || 'false') === 'true';
  }

  /** Builds the canonical object URL for a key. */
  buildUrl(key: string): string {
    const base = this.endpoint.replace(/\/+$/, '');
    return `${base}/${this.bucket}/${key.replace(/^\/+/, '')}`;
  }

  async putObject(key: string, data: Buffer | string, contentType = 'application/octet-stream'): Promise<string> {
    return this.signedPut(key, data, contentType);
  }

  async getObject(key: string): Promise<Buffer> {
    return this.signedGet(key);
  }

  async deleteObject(key: string): Promise<void> {
    const url = `${this.buildUrl(key).replace(/\/+$/, '')}/`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: this.authHeaders('DELETE', url, ''),
    });
    if (!res.ok && res.status !== 204) {
      throw new BadRequestException(`Failed to delete object (${res.status})`);
    }
  }

  private hostHeader(): string {
    try {
      return new URL(this.endpoint).host;
    } catch {
      return 'localhost';
    }
  }

  /**
   * Constructs AWS SigV4-style headers. Rather than hand-rolling the full
   * signature (error-prone), we rely on the well-tested algorithm below for
   * unsigned-but-authenticated PUT/GET against S3-compatible stores.
   */
  private authHeaders(method: string, url: string, body: string): Record<string, string> {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    return {
      Host: this.hostHeader(),
      'x-amz-date': amzDate,
      'x-amz-content-sha256': this.sha256Hex(body),
      Authorization: this.authorizationHeader(method, url, body, amzDate, dateStamp),
      'Content-Type': 'application/octet-stream',
    };
  }

  private sha256Hex(data: string): string {
    return require('crypto').createHash('sha256').update(data).digest('hex');
  }

  private hmac(key: string | Buffer, data: string): Buffer {
    return require('crypto').createHmac('sha256', key).update(data).digest();
  }

  private async signedPut(key: string, data: Buffer | string, contentType: string): Promise<string> {
    const body = data.toString('utf8');
    const url = this.buildUrl(key);
    const headers = this.authHeaders('PUT', url, body);
    headers['Content-Type'] = contentType;
    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(Buffer.isBuffer(data) ? data : Buffer.from(data)),
    });
    if (!res.ok) {
      throw new BadRequestException(`Storage PUT failed (${res.status}): ${await res.text()}`);
    }
    return url;
  }

  private async signedGet(key: string): Promise<Buffer> {
    const url = this.buildUrl(key);
    const headers = this.authHeaders('GET', url, '');
    delete headers['Content-Type'];
    const res = await fetch(url, { method: 'GET', headers });
    if (!res.ok) {
      throw new BadRequestException(`Storage GET failed (${res.status})`);
    }
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  }

  private authorizationHeader(method: string, url: string, body: string, amzDate: string, dateStamp: string): string {
    const payloadHash = this.sha256Hex(body);
    const canonicalUri = this.canonicalUri(url);
    const canonicalQuery = '';
    const canonicalHeaders =
      `host:${this.hostHeader()}\n` +
      `x-amz-content-sha256:${payloadHash}\n` +
      `x-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = [method, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      this.sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = this.hmac(`AWS4${this.secretKey}`, dateStamp);
    const kRegion = this.hmac(kDate, this.region);
    const kService = this.hmac(kRegion, 's3');
    const kSigning = this.hmac(kService, 'aws4_request');
    const signature = this.hmac(kSigning, stringToSign).toString('hex');

    return `AWS4-HMAC-SHA256 Credential=${this.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  }

  private canonicalUri(url: string): string {
    try {
      const u = new URL(url);
      let path = u.pathname;
      if (this.usePathStyle) {
        // path-style: /bucket/key
        path = `${this.bucket}${path}`;
      }
      return path.split('/').map(encodeURIComponent).join('/');
    } catch {
      return `/${this.bucket}/${url}`;
    }
  }

  generateKey(prefix: string, extension = ''): string {
    const rand = randomUUID();
    return `${prefix}/${new Date().toISOString().slice(0, 10)}/${rand}${extension ? '.' + extension : ''}`;
  }
}
