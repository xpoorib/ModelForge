import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { Request, Response } from 'express';
import { randomUUID } from 'crypto';

export const CORRELATION_HEADER = 'x-correlation-id';

/**
 * Attaches a correlation ID to every request and echoes it back in the
 * response header so distributed traces (NestJS -> ML service -> provider)
 * can be correlated end to end.
 */
@Injectable()
export class CorrelationIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const incoming = req.headers[CORRELATION_HEADER] as string | undefined;
    const correlationId = incoming || randomUUID();

    req.correlationId = correlationId;
    res.setHeader(CORRELATION_HEADER, correlationId);

    return next.handle();
  }
}
