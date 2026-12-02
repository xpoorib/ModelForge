import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { CORRELATION_HEADER } from '../interceptors/correlation-id.interceptor';

/**
 * Centralized error handler. Normalizes every thrown error into a consistent
 * JSON envelope with a correlation id, and never leaks internal stack details
 * to clients.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpException');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    const correlationId =
      (req as Request & { correlationId?: string }).correlationId ||
      (req.headers[CORRELATION_HEADER] as string | undefined) ||
      'unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let error = 'InternalServerError';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'string') {
        message = response;
      } else if (response && typeof response === 'object') {
        const body = response as Record<string, unknown>;
        message = (body.message as string) || exception.message;
        error = (body.error as string) || exception.name;
        if (Array.isArray(body.message)) {
          message = body.message.join('; ');
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
    }

    res.status(status).json({
      statusCode: status,
      message,
      error,
      correlationId,
    });
  }
}
