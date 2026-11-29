import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../src/server';
import prisma from '../src/lib/prisma';

const ADMIN = { email: 'admin@enterprisex.dev', password: 'Password123!' };
const WAREHOUSE = { email: 'warehouse@enterprisex.dev', password: 'Password123!' };

async function login(credentials: { email: string; password: string }) {
  const response = await request(app).post('/api/auth/login').send(credentials);
  expect(response.status).toBe(200);
  expect(response.body.success).toBe(true);
  return response.body.data as { accessToken: string; refreshToken: string; user: { role: string } };
}

describe('EnterpriseX API', () => {
  let adminToken: string;
  let refreshToken: string;
  let warehouseToken: string;

  beforeAll(async () => {
    const admin = await login(ADMIN);
    adminToken = admin.accessToken;
    refreshToken = admin.refreshToken;
    warehouseToken = (await login(WAREHOUSE)).accessToken;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('exposes a health endpoint', async () => {
    const response = await request(app).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
  });

  it('rejects invalid credentials with a safe message', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: ADMIN.email, password: 'definitely-wrong' });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(JSON.stringify(response.body)).not.toContain('stack');
  });

  it('protects business endpoints with bearer authentication', async () => {
    const response = await request(app).get('/api/vendors');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns paginated vendors with a request id', async () => {
    const response = await request(app)
      .get('/api/vendors?page=1&limit=2')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(Array.isArray(response.body.data)).toBe(true);
    expect(response.body.meta.requestId).toBeTruthy();
    expect(response.body.meta.total).toBeGreaterThanOrEqual(3);
  });

  it('enforces resource-level role authorization', async () => {
    const response = await request(app)
      .get('/api/finance/journals')
      .set('Authorization', `Bearer ${warehouseToken}`);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('rotates refresh tokens', async () => {
    const response = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken });
    expect(response.status).toBe(200);
    expect(response.body.data.accessToken).toBeTruthy();
    expect(response.body.data.refreshToken).not.toBe(refreshToken);
    refreshToken = response.body.data.refreshToken;
  });

  it('validates workflow input before touching the database', async () => {
    const response = await request(app)
      .post('/api/workflows/purchase-to-pay')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vendorCode: '', items: [] });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('completes a purchase-to-pay workflow with consistent journals', async () => {
    const response = await request(app)
      .post('/api/workflows/purchase-to-pay')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vendorCode: 'VEND-001',
        warehouseCode: 'WH-MAIN',
        departmentCode: 'OPERATIONS',
        items: [{ sku: 'MOUSE-01', description: 'Wireless Mouse', quantity: 2, unitPrice: 650 }],
        taxRate: 18,
      });

    expect(response.status).toBe(201);
    const result = response.body.data;
    expect(result.steps).toHaveLength(5);
    expect(result.steps.every((step: { status: string }) => step.status === 'COMPLETED')).toBe(true);

    const journals = await prisma.journalEntry.findMany({
      where: { sourceId: result.steps[1].entityId },
      include: { lines: true },
    });
    if (journals.length) {
      for (const journal of journals) {
        const debit = journal.lines.reduce((sum, line) => sum + Number(line.debit), 0);
        const credit = journal.lines.reduce((sum, line) => sum + Number(line.credit), 0);
        expect(debit).toBeCloseTo(credit, 2);
      }
    }
  });

  it('completes an order-to-cash workflow', async () => {
    const response = await request(app)
      .post('/api/workflows/order-to-cash')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerName: 'Test Retail Customer',
        warehouseCode: 'WH-MAIN',
        items: [{ sku: 'CHAIR-01', quantity: 1, unitPrice: 9000 }],
        taxRate: 18,
      });
    expect(response.status).toBe(201);
    expect(response.body.data.type).toBe('ORDER_TO_CASH');
    expect(response.body.data.steps.length).toBeGreaterThanOrEqual(5);
  });

  it('returns structured dashboard metrics', async () => {
    const response = await request(app)
      .get('/api/reports/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.data.counts).toHaveProperty('purchaseOrders');
    expect(response.body.data.journals).toHaveProperty('balanced');
  });
});
