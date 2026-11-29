/** Shared domain types for the EnterpriseX web client. */

export interface ApiMeta {
  requestId?: string;
  total?: number;
  count?: number;
  page?: number;
  limit?: number;
  totalPages?: number;
  [key: string]: unknown;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  orgId?: string | null;
  orgName?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  warehouseId?: string | null;
  warehouseName?: string | null;
  [key: string]: unknown;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface Vendor {
  id: string;
  code?: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  taxId?: string | null;
  address?: string | null;
  paymentTerms?: string | null;
  status?: string;
  isActive?: boolean;
  createdAt?: string;
  [key: string]: unknown;
}

export interface Account {
  id: string;
  code: string;
  name: string;
  type: string;
  parentId?: string | null;
  isActive?: boolean;
  balance?: number;
  [key: string]: unknown;
}

export interface LineItem {
  id?: string;
  sku?: string;
  itemCode?: string;
  description?: string;
  quantity: number;
  unitPrice?: number;
  amount?: number;
  taxRate?: number;
  [key: string]: unknown;
}

export interface PurchaseOrder {
  id: string;
  number?: string;
  poNumber?: string;
  reference?: string;
  vendorId?: string;
  vendorCode?: string;
  vendorName?: string;
  vendor?: { id?: string; code?: string; name?: string } | null;
  warehouse?: { id?: string; code?: string; name?: string } | null;
  status?: string;
  currency?: string;
  total?: number;
  totalAmount?: number;
  subtotal?: number;
  taxAmount?: number;
  expectedAt?: string;
  expectedDate?: string;
  approvedAt?: string | null;
  notes?: string | null;
  items?: LineItem[];
  createdAt?: string;
  [key: string]: unknown;
}

export interface GoodsReceipt {
  id: string;
  number?: string;
  grNumber?: string;
  purchaseOrderId?: string;
  poId?: string;
  poNumber?: string;
  po?: { id?: string; poNumber?: string; vendor?: { code?: string; name?: string } | null } | null;
  vendorName?: string;
  warehouseName?: string;
  warehouse?: { id?: string; code?: string; name?: string } | null;
  receivedAt?: string;
  status?: string;
  notes?: string | null;
  lines?: LineItem[];
  items?: LineItem[];
  createdAt?: string;
  [key: string]: unknown;
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  quantity?: number;
  availableQuantity?: number;
  reservedQuantity?: number;
  reorderLevel?: number;
  unit?: string;
  averageCost?: number;
  stockValue?: number;
  value?: number;
  warehouseName?: string;
  warehouse?: { id?: string; code?: string; name?: string } | null;
  category?: string | null;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface LedgerEntry {
  id: string;
  itemId?: string;
  sku?: string;
  itemName?: string;
  type?: string;
  movementType?: string;
  quantity?: number;
  balanceAfter?: number;
  balanceValue?: number;
  reference?: string;
  warehouse?: { id?: string; code?: string; name?: string } | null;
  createdAt?: string;
  [key: string]: unknown;
}

export interface SalesOrder {
  id: string;
  number?: string;
  soNumber?: string;
  customerName?: string;
  customerEmail?: string | null;
  warehouse?: { id?: string; code?: string; name?: string } | null;
  status?: string;
  currency?: string;
  total?: number;
  totalAmount?: number;
  subtotal?: number;
  taxAmount?: number;
  confirmedAt?: string | null;
  fulfilledAt?: string | null;
  notes?: string | null;
  items?: LineItem[];
  createdAt?: string;
  [key: string]: unknown;
}

export interface Invoice {
  id: string;
  number?: string;
  invoiceNumber?: string;
  type?: string;
  customerName?: string;
  vendor?: { id?: string; code?: string; name?: string } | null;
  salesOrderId?: string;
  status?: string;
  currency?: string;
  amount?: number;
  total?: number;
  totalAmount?: number;
  balance?: number;
  dueAt?: string;
  dueDate?: string;
  issuedAt?: string;
  postedAt?: string | null;
  items?: LineItem[];
  lines?: LineItem[];
  createdAt?: string;
  [key: string]: unknown;
}

export interface Payment {
  id: string;
  invoiceId?: string;
  invoiceNumber?: string;
  paymentNumber?: string;
  customerName?: string;
  amount: number;
  currency?: string;
  method?: string;
  reference?: string | null;
  status?: string;
  paidAt?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface Approval {
  id: string;
  type?: string;
  entityType?: string;
  entityId?: string;
  title?: string;
  requestedBy?: string;
  assigneeName?: string;
  approver?: { id?: string; name?: string; email?: string } | null;
  purchaseOrder?: { id?: string; poNumber?: string; status?: string; totalAmount?: number } | null;
  status?: string;
  risk?: string;
  comment?: string | null;
  createdAt?: string;
  decidedAt?: string | null;
  [key: string]: unknown;
}

export interface AuditLog {
  id: string;
  action?: string;
  actor?: string;
  actorName?: string;
  userId?: string;
  entityType?: string;
  entityId?: string;
  ipAddress?: string | null;
  details?: unknown;
  createdAt?: string;
  timestamp?: string;
  [key: string]: unknown;
}

export interface IntegrationJob {
  id: string;
  type?: string;
  channel?: string;
  status?: string;
  provider?: string;
  payload?: unknown;
  error?: string | null;
  attempts?: number;
  createdAt?: string;
  completedAt?: string | null;
  [key: string]: unknown;
}

export interface WorkflowExecution {
  id: string;
  workflow?: string;
  name?: string;
  type?: string;
  status?: string;
  currentStep?: string;
  startedAt?: string;
  completedAt?: string | null;
  error?: string | null;
  context?: unknown;
  [key: string]: unknown;
}

export interface JournalEntry {
  id: string;
  number?: string;
  description?: string;
  status?: string;
  total?: number;
  createdAt?: string;
  [key: string]: unknown;
}

export interface FinancialPeriod {
  id: string;
  code: string;
  status?: string;
  startDate?: string;
  endDate?: string;
  [key: string]: unknown;
}

export interface KpiData {
  label: string;
  value: string | number;
  change?: string | number | null;
  hint?: string;
}

export interface ChartPoint {
  name: string;
  value: number;
  secondary?: number;
}

export interface DashboardData {
  kpis?: KpiData[];
  metrics?: KpiData[] | Record<string, unknown>;
  summary?: KpiData[] | Record<string, unknown>;
  revenueTrend?: ChartPoint[];
  cashFlow?: ChartPoint[];
  alerts?: unknown[];
  [key: string]: unknown;
}

export interface ReportData {
  metrics?: KpiData[] | Record<string, unknown>;
  kpis?: KpiData[];
  series?: ChartPoint[];
  rows?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}
