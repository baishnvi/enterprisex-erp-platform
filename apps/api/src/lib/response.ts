import { Response } from 'express';
import { ApiSuccess, PaginationMeta } from '@enterprisex/shared';

export const sendSuccess = <T>(
  res: Response,
  data: T,
  meta?: Partial<PaginationMeta> & { requestId: string },
  statusCode = 200,
): Response => {
  const body: ApiSuccess<T> = {
    success: true,
    data,
    meta: meta ?? { requestId: res.locals.requestId as string },
  };
  return res.status(statusCode).json(body);
};

export const sendCreated = <T>(res: Response, data: T, meta?: { requestId: string }) =>
  sendSuccess(res, data, meta ?? { requestId: res.locals.requestId as string }, 201);

export const paginate = (page: number, limit: number, total: number, requestId: string) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
  requestId,
});
