import 'express';

declare module 'express-serve-static-core' {
  interface Request {
    correlationId?: string;
    user?: {
      userId: string;
      email: string;
      role: string;
      workspaceId: string;
      membershipId: string;
    };
  }
}
