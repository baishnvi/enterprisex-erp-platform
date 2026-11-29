import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import { AppError } from './errors';

const accessSecret = () => process.env.JWT_ACCESS_SECRET || 'dev-access-secret-change-me';
const refreshSecret = () => process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret-change-me';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: Role;
  orgId: string;
  branchId?: string | null;
  warehouseId?: string | null;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  type: 'refresh';
  jti: string;
}

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const comparePassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

export const signAccessToken = (payload: Omit<AccessTokenPayload, 'type'>) =>
  jwt.sign({ ...payload, type: 'access' }, accessSecret(), {
    expiresIn: (process.env.JWT_ACCESS_TTL || '15m') as jwt.SignOptions['expiresIn'],
  });

export const signRefreshToken = (payload: Omit<RefreshTokenPayload, 'type'>) =>
  jwt.sign({ ...payload, type: 'refresh' }, refreshSecret(), {
    expiresIn: (process.env.JWT_REFRESH_TTL || '7d') as jwt.SignOptions['expiresIn'],
  });

export const verifyAccessToken = (token: string): AccessTokenPayload => {
  try {
    const decoded = jwt.verify(token, accessSecret()) as AccessTokenPayload;
    if (decoded.type !== 'access') throw new Error('wrong token type');
    return decoded;
  } catch {
    throw new AppError('Invalid or expired access token', 401, 'UNAUTHORIZED');
  }
};

export const verifyRefreshToken = (token: string): RefreshTokenPayload => {
  try {
    const decoded = jwt.verify(token, refreshSecret()) as RefreshTokenPayload;
    if (decoded.type !== 'refresh') throw new Error('wrong token type');
    return decoded;
  } catch {
    throw new AppError('Invalid or expired refresh token', 401, 'UNAUTHORIZED');
  }
};

export const hashToken = (token: string) =>
  require('crypto').createHash('sha256').update(token).digest('hex');
