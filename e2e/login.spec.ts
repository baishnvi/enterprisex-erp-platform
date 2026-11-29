import { expect, test } from '@playwright/test';

test.describe('EnterpriseX authentication', () => {
  test('demo admin can sign in and see the dashboard', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel(/email/i).fill('admin@enterprisex.dev');
    await page.getByLabel(/password/i).fill('Password123!');
    await page.getByRole('button', { name: /sign in|login/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/EnterpriseX/i).first()).toBeVisible();
  });

  test('invalid credentials show a safe error', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel(/email/i).fill('admin@enterprisex.dev');
    await page.getByLabel(/password/i).fill('WrongPassword!');
    await page.getByRole('button', { name: /sign in|login/i }).click();
    await expect(page.getByText(/invalid email or password/i)).toBeVisible();
  });
});
