import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

export interface AuthUser {
  userId: string;
  email: string;
  role: string;
  workspaceId: string;
  membershipId: string;
}

/**
 * Extracts the authenticated user from the request context.
 * Must be used behind JwtAuthGuard.
 */
export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): AuthUser => {
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    return req.user!;
  },
);
