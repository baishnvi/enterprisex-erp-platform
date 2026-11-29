import { Router } from 'express';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { StatusCodes } from 'http-status-codes';
import { prisma } from '../lib/prisma';
import { asyncHandler, authenticate, validate } from '../middleware';
import { badRequest, conflict, unauthorized } from '../lib/errors';
import {
  comparePassword,
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../lib/auth';
import { sendCreated, sendSuccess } from '../lib/response';
import { writeAudit } from '../lib/audit';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().min(2),
  role: z.nativeEnum(Role).default('PROCUREMENT_OFFICER'),
  orgCode: z.string().default('ENTERPRISEX'),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post(
  '/register',
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { email, password, name, role, orgCode } = req.body as z.infer<typeof registerSchema>;
    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (existing) throw conflict('An account with this email already exists');

    const org = await prisma.organization.findUnique({ where: { code: orgCode } });
    if (!org) throw badRequest('Organization not found. Run database seed first.');

    const user = await prisma.user.create({
      data: {
        email: email.toLowerCase(),
        passwordHash: await hashPassword(password),
        name,
        role,
        orgId: org.id,
      },
      select: { id: true, email: true, name: true, role: true, orgId: true },
    });

    await writeAudit({
      userId: user.id,
      action: 'USER_REGISTERED',
      entityType: 'User',
      entityId: user.id,
      req,
    });

    sendCreated(res, user, { requestId: res.locals.requestId as string });
  }),
);

authRouter.post(
  '/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: {
        organization: { select: { code: true, name: true } },
        branch: { select: { id: true, name: true } },
        warehouse: { select: { id: true, name: true } },
      },
    });
    if (!user || !user.isActive || !(await comparePassword(password, user.passwordHash))) {
      throw unauthorized('Invalid email or password');
    }

    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      orgId: user.orgId,
      branchId: user.branchId,
      warehouseId: user.warehouseId,
    });
    const jti = randomUUID();
    const refreshToken = signRefreshToken({ sub: user.id, jti });
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: hashToken(refreshToken), expiresAt },
    });

    await writeAudit({ userId: user.id, action: 'USER_LOGIN', entityType: 'User', entityId: user.id, req });

    sendSuccess(res, {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        orgId: user.orgId,
        orgName: user.organization.name,
        branchId: user.branchId,
        branchName: user.branch?.name ?? null,
        warehouseId: user.warehouseId,
        warehouseName: user.warehouse?.name ?? null,
      },
    }, { requestId: res.locals.requestId as string });
  }),
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const token = req.body?.refreshToken as string | undefined;
    if (!token) throw unauthorized('Refresh token required');
    const payload = verifyRefreshToken(token);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) throw unauthorized('Refresh token is no longer valid');

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.isActive) throw unauthorized('User account is inactive');

    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      orgId: user.orgId,
      branchId: user.branchId,
      warehouseId: user.warehouseId,
    });
    const jti = randomUUID();
    const refreshToken = signRefreshToken({ sub: user.id, jti });
    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    sendSuccess(res, { accessToken, refreshToken }, { requestId: res.locals.requestId as string });
  }),
);

authRouter.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    const token = req.body?.refreshToken as string | undefined;
    if (token) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(token), userId: req.user!.id },
        data: { revokedAt: new Date() },
      });
    }
    await writeAudit({ userId: req.user!.id, action: 'USER_LOGOUT', entityType: 'User', entityId: req.user!.id, req });
    sendSuccess(res, { loggedOut: true }, { requestId: res.locals.requestId as string });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true, email: true, name: true, role: true, orgId: true,
        branchId: true, warehouseId: true,
        organization: { select: { name: true, code: true } },
      },
    });
    sendSuccess(res, user, { requestId: res.locals.requestId as string });
  }),
);

authRouter.get('/csrf', (_req, res) => {
  res.status(StatusCodes.OK).json({ csrfToken: 'not-required-for-jwt-bearer-auth' });
});
