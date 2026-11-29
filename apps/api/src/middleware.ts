import { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodSchema } from 'zod';
import { Role } from '@prisma/client';
import { ModuleKey, canAccessModule } from '@enterprisex/shared';
import { AppError, badRequest, forbidden, unauthorized } from './lib/errors';
import { verifyAccessToken } from './lib/auth';
import { prisma } from './lib/prisma';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        role: Role;
        orgId: string;
        branchId?: string | null;
        warehouseId?: string | null;
      };
    }
  }
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export const requestIdMiddleware: RequestHandler = (req, res, next) => {
  const incoming = req.header('x-request-id');
  const requestId = incoming || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  res.locals.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  next();
};

export const authenticate: RequestHandler = asyncHandler(async (req, _res, next) => {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  const payload = verifyAccessToken(header.slice(7));

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { id: true, email: true, role: true, orgId: true, branchId: true, warehouseId: true, isActive: true },
  });
  if (!user || !user.isActive) throw unauthorized('User account is inactive or no longer exists');

  req.user = {
    id: user.id,
    email: user.email,
    role: user.role,
    orgId: user.orgId,
    branchId: user.branchId,
    warehouseId: user.warehouseId,
  };
  next();
});

export const requireRoles = (...roles: Role[]): RequestHandler => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role)) return next(forbidden('Your role cannot perform this action'));
  next();
};

export const requireModule = (module: ModuleKey): RequestHandler => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (!canAccessModule(req.user.role, module)) return next(forbidden(`Module '${module}' is not available for your role`));
  next();
};

/** Resource-level guard: ADMIN bypasses, same org + optional same branch/warehouse. */
export const requireSameScope = (scope: 'org' | 'branch' | 'warehouse'): RequestHandler => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (req.user.role === 'ADMIN') return next();
  const branchId = req.params.branchId ?? req.body?.branchId;
  const warehouseId = req.params.warehouseId ?? req.body?.warehouseId;
  if (scope === 'branch' && branchId && req.user.branchId && branchId !== req.user.branchId) {
    return next(forbidden('Resource belongs to another branch'));
  }
  if (scope === 'warehouse' && warehouseId && req.user.warehouseId && warehouseId !== req.user.warehouseId) {
    return next(forbidden('Resource belongs to another warehouse'));
  }
  next();
};

export const validate =
  (schema: ZodSchema, source: 'body' | 'query' | 'params' = 'body'): RequestHandler =>
  (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      return next(badRequest('Invalid request payload', result.error.flatten()));
    }
    // Express query is writable in v4
    (req as unknown as Record<string, unknown>)[source] = result.data;
    next();
  };

export const errorHandler = (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const requestId = (res.locals.requestId as string) || 'unknown';
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: { code: err.code, message: err.message, details: err.details },
      meta: { requestId },
    });
  }
  console.error('[unhandled]', err);
  return res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    meta: { requestId },
  });
};
