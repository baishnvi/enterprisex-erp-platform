export type Role =
  | 'ADMIN'
  | 'PROCUREMENT_OFFICER'
  | 'WAREHOUSE_OPERATOR'
  | 'SALES_USER'
  | 'FINANCE_OFFICER'
  | 'DEPARTMENT_MANAGER';

export type ModuleKey =
  | 'finance'
  | 'procurement'
  | 'inventory'
  | 'sales'
  | 'vendor'
  | 'executive'
  | 'reporting';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  requestId: string;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: Partial<PaginationMeta> & { requestId: string };
}

export interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta: { requestId: string };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export const MODULES: ModuleKey[] = [
  'finance',
  'procurement',
  'inventory',
  'sales',
  'vendor',
  'executive',
  'reporting',
];

export const ROLE_MODULES: Record<Role, ModuleKey[]> = {
  ADMIN: MODULES,
  DEPARTMENT_MANAGER: ['executive', 'reporting', 'procurement', 'sales', 'finance'],
  PROCUREMENT_OFFICER: ['procurement', 'vendor', 'executive', 'reporting'],
  WAREHOUSE_OPERATOR: ['inventory', 'procurement', 'executive', 'reporting'],
  SALES_USER: ['sales', 'inventory', 'executive', 'reporting'],
  FINANCE_OFFICER: ['finance', 'reporting', 'executive', 'sales', 'procurement'],
};

export const canAccessModule = (role: Role, module: ModuleKey): boolean =>
  ROLE_MODULES[role]?.includes(module) ?? false;
