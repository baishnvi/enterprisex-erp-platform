import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient, Role, AccountType } from '@prisma/client';

const prisma = new PrismaClient();

const accounts: Array<{ code: string; name: string; type: AccountType }> = [
  { code: '1000', name: 'Cash and Bank', type: 'ASSET' },
  { code: '1100', name: 'Accounts Receivable', type: 'ASSET' },
  { code: '1200', name: 'Inventory', type: 'ASSET' },
  { code: '2100', name: 'Accounts Payable', type: 'LIABILITY' },
  { code: '2200', name: 'Goods Received Not Invoiced', type: 'LIABILITY' },
  { code: '4000', name: 'Sales Revenue', type: 'REVENUE' },
  { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE' },
  { code: '6000', name: 'Operating Expenses', type: 'EXPENSE' },
  { code: '7000', name: 'Tax Payable', type: 'LIABILITY' },
];

const users: Array<{ email: string; name: string; role: Role; branch: string; warehouse: string }> = [
  { email: 'admin@enterprisex.dev', name: 'ERP Administrator', role: 'ADMIN', branch: 'HO', warehouse: 'WH-MAIN' },
  { email: 'procurement@enterprisex.dev', name: 'Priya Sharma', role: 'PROCUREMENT_OFFICER', branch: 'HO', warehouse: 'WH-MAIN' },
  { email: 'warehouse@enterprisex.dev', name: 'Rohan Verma', role: 'WAREHOUSE_OPERATOR', branch: 'HO', warehouse: 'WH-MAIN' },
  { email: 'sales@enterprisex.dev', name: 'Ananya Iyer', role: 'SALES_USER', branch: 'HO', warehouse: 'WH-MAIN' },
  { email: 'finance@enterprisex.dev', name: 'Meera Nair', role: 'FINANCE_OFFICER', branch: 'HO', warehouse: 'WH-MAIN' },
  { email: 'manager@enterprisex.dev', name: 'Karan Mehta', role: 'DEPARTMENT_MANAGER', branch: 'HO', warehouse: 'WH-MAIN' },
];

async function main() {
  const passwordHash = await bcrypt.hash('Password123!', 10);

  const org = await prisma.organization.upsert({
    where: { code: 'ENTERPRISEX' },
    update: { name: 'EnterpriseX Demo Organization' },
    create: { code: 'ENTERPRISEX', name: 'EnterpriseX Demo Organization' },
  });

  const branch = await prisma.branch.upsert({
    where: { orgId_code: { orgId: org.id, code: 'HO' } },
    update: { name: 'Head Office' },
    create: { orgId: org.id, code: 'HO', name: 'Head Office' },
  });

  const department = await prisma.department.upsert({
    where: { orgId_code: { orgId: org.id, code: 'OPERATIONS' } },
    update: { name: 'Operations' },
    create: { orgId: org.id, branchId: branch.id, code: 'OPERATIONS', name: 'Operations' },
  });

  const warehouse = await prisma.warehouse.upsert({
    where: { orgId_code: { orgId: org.id, code: 'WH-MAIN' } },
    update: { name: 'Main Warehouse' },
    create: { orgId: org.id, branchId: branch.id, code: 'WH-MAIN', name: 'Main Warehouse' },
  });

  for (const account of accounts) {
    await prisma.account.upsert({
      where: { code: account.code },
      update: { name: account.name, type: account.type },
      create: account,
    });
  }

  await prisma.financialPeriod.upsert({
    where: { code: 'FY2026-01' },
    update: {},
    create: {
      code: 'FY2026-01',
      startDate: new Date('2026-01-01T00:00:00Z'),
      endDate: new Date('2026-12-31T23:59:59Z'),
      status: 'OPEN',
    },
  });

  for (const user of users) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: { name: user.name, role: user.role, passwordHash, isActive: true },
      create: {
        email: user.email,
        name: user.name,
        role: user.role,
        passwordHash,
        orgId: org.id,
        branchId: branch.id,
        departmentId: department.id,
        warehouseId: warehouse.id,
      },
    });
  }

  const vendors = [
    { code: 'VEND-001', name: 'Acme Supplies Pvt Ltd', email: 'billing@acme.example', phone: '+91 22 4000 1000', taxId: 'GSTIN27AACCA1234A1Z5' },
    { code: 'VEND-002', name: 'Global Parts Co.', email: 'accounts@globalparts.example', phone: '+91 11 3000 2000', taxId: 'GSTIN07AABCG5678B1Z2' },
    { code: 'VEND-003', name: 'Office Essentials', email: 'sales@officeessentials.example', phone: '+91 80 2000 3000', taxId: 'GSTIN29AACCO9012C1Z3' },
  ];
  for (const vendor of vendors) {
    await prisma.vendor.upsert({ where: { code: vendor.code }, update: vendor, create: vendor });
  }

  const inventory = [
    { sku: 'LAPTOP-01', name: 'Business Laptop 14"', quantity: 12, averageCost: 45000 },
    { sku: 'MOUSE-01', name: 'Wireless Mouse', quantity: 60, averageCost: 650 },
    { sku: 'CHAIR-01', name: 'Ergonomic Office Chair', quantity: 20, averageCost: 8500 },
  ];
  for (const item of inventory) {
    await prisma.inventoryItem.upsert({
      where: { sku: item.sku },
      update: { name: item.name, quantity: item.quantity, averageCost: item.averageCost },
      create: { ...item, warehouseId: warehouse.id },
    });
  }

  console.log('Seed completed successfully.');
  console.log('Demo login: admin@enterprisex.dev / Password123!');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
