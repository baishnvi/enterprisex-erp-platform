import { Request } from 'express';
import { prisma } from './prisma';

export interface AuditInput {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  req?: Request;
}

export const writeAudit = async ({
  userId,
  action,
  entityType,
  entityId,
  metadata,
  req,
}: AuditInput) => {
  try {
    await prisma.auditLog.create({
      data: {
        userId: userId ?? null,
        action,
        entityType,
        entityId: entityId ?? null,
        metadata: (metadata ?? {}) as never,
        ip: req?.ip ?? req?.socket?.remoteAddress ?? null,
      },
    });
  } catch (error) {
    // Audit must never break a business transaction.
    console.error('[audit] failed to write audit log', error);
  }
};
