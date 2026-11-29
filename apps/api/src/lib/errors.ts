import { StatusCodes } from 'http-status-codes';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    message: string,
    statusCode: number = StatusCodes.BAD_REQUEST,
    code: string = 'BAD_REQUEST',
    details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Error.captureStackTrace?.(this, AppError);
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(message, StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', details);

export const unauthorized = (message = 'Authentication required') =>
  new AppError(message, StatusCodes.UNAUTHORIZED, 'UNAUTHORIZED');

export const forbidden = (message = 'You do not have access to this resource') =>
  new AppError(message, StatusCodes.FORBIDDEN, 'FORBIDDEN');

export const notFound = (entity = 'Resource') =>
  new AppError(`${entity} not found`, StatusCodes.NOT_FOUND, 'NOT_FOUND');

export const conflict = (message: string, details?: unknown) =>
  new AppError(message, StatusCodes.CONFLICT, 'CONFLICT', details);

export const unprocessable = (message: string, details?: unknown) =>
  new AppError(message, StatusCodes.UNPROCESSABLE_ENTITY, 'BUSINESS_RULE_VIOLATION', details);
