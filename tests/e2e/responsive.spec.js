import { expect, test } from '@playwright/test';

test('homepage has no horizontal overflow and exposes community navigation', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/UrbanFix/i);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  const label = page.viewportSize().width < 640 ? 'Community' : 'Community Tasks';
  await expect(page.getByText(label, { exact: true }).filter({ visible: true })).toBeVisible();

  await page.getByRole('button', { name: /Authority Portal|Admin/ }).click();
  await page.getByRole('button', { name: /Judge demo access/ }).click();
  await expect(page.getByPlaceholder('Admin username')).toHaveValue('admin');
  await expect(page.getByPlaceholder('Password')).toHaveValue('admin');
});

test('judge can inspect the tracking flow without guessing a case ID', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Track with Case ID' }).click();
  await expect(page.getByRole('heading', { name: 'Track a Civic Incident' })).toBeVisible();

  await page.getByRole('button', { name: 'View a verified demo case' }).click();
  await expect(page.getByText('Explainable priority')).toBeVisible();
  await expect(page.getByRole('button', { name: 'View accountability receipt' })).toBeVisible();
});
