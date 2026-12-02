import { Injectable, Logger, LogLevel } from '@nestjs/common';

/**
 * Structured logger that emits JSON lines for observability.
 * In development it falls back to pretty Nest logs; in production it emits
 * newline-delimited JSON compatible with Logstash / Loki / OpenTelemetry.
 */
@Injectable()
export class StructuredLogger {
  private readonly logger = new Logger('ModelForge');

  log(message: string, context: Record<string, unknown> = {}) {
    this.write('INFO', message, context);
  }

  error(message: string, context: Record<string, unknown> = {}, trace?: string) {
    this.write('ERROR', message, { ...context, trace }, trace);
  }

  warn(message: string, context: Record<string, unknown> = {}) {
    this.write('WARN', message, context);
  }

  debug(message: string, context: Record<string, unknown> = {}) {
    if (process.env.NODE_ENV !== 'production') {
      this.write('DEBUG', message, context);
    }
  }

  private write(level: string, message: string, context: Record<string, unknown>, trace?: string) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...context,
    };
    if (process.env.NODE_ENV === 'production') {
      process.stdout.write(JSON.stringify(entry) + '\n');
    } else {
      const fn = level === 'ERROR' ? this.logger.error : level === 'WARN' ? this.logger.warn : this.logger.log;
      fn.call(this.logger, message, trace || JSON.stringify(context));
    }
  }
}
