import { expect, test } from '@playwright/test';

test.describe('Purchase-to-pay workflow', () => {
  test('admin can run the workflow from the UI and see a completed result', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel(/email/i).fill('admin@enterprisex.dev');
    await page.getByLabel(/password/i).fill('Password123!');
    await page.getByRole('button', { name: /sign in|login/i }).click();
    await page.goto('/workflows');
    await page.getByRole('button', { name: /purchase.to.pay|new workflow/i }).first().click();
    await expect(page.getByText(/completed|success/i).first()).toBeVisible({ timeout: 20_000 });
  });
});
