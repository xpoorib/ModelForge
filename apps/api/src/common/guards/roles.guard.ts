import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, roleAtLeast } from '@modelforge/shared';

export const ROLES_KEY = 'roles';

/**
 * Metadata decorator to restrict an endpoint to one or more roles.
 * Usage: @UseGuards(RolesGuard) @Roles('ADMIN', 'DATA_SCIENTIST')
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/**
 * Enforces role-based access control against the authenticated user's role,
 * which is attached to the request by JwtAuthGuard.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest<{
      user?: { role?: string };
    }>();
    const userRole = req.user?.role as Role | undefined;
    if (!userRole) {
      throw new ForbiddenException('No role assigned to this session');
    }
    const allowed = required.some((r) => roleAtLeast(userRole, r));
    if (!allowed) {
      throw new ForbiddenException(
        `Requires one of roles: ${required.join(', ')}`,
      );
    }
    return true;
  }
}
