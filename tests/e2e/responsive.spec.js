import { expect, test } from '@playwright/test';

const report = {
  complaint_id: 'CP-E2E', summary: 'Pothole near the market', category: 'Road Infrastructure',
  severity: 'High', status: 'Resolved', data_label: 'Live', department: 'Roads Department',
  priority_score: 54, fully_verified: true,
  location: { area: 'Karachi', latitude: 24.861, longitude: 67.01 },
  status_history: [{ status: 'Resolved', at: '2026-10-24T12:00:00Z' }],
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/geo/cities') return route.fulfill({ json: { cities: [] } });
    if (path === '/api/activity/city-impact') return route.fulfill({ json: { total_reports: 1, resolved_reports: 1, resolution_rate: 100 } });
    if (path === '/api/activity/resolutions') return route.fulfill({ json: { resolutions: [report] } });
    if (path === '/api/community/posts') return route.fulfill({ json: { posts: [] } });
    if (path === '/api/complaints') return route.fulfill({ json: { complaints: [report] } });
    if (path === '/api/track/CP-E2E') return route.fulfill({ json: { complaint: report } });
    if (path === '/api/track/CP-E2E/receipt') return route.fulfill({ json: {
      complaint_id: 'CP-E2E', ai_assessment: { category: 'Road Infrastructure', confidence: .92 },
      priority: { score: 54 }, incident_report_count: 1,
      resolution: { fully_verified: true, approvals: { contractor: true, government: true } },
    } });
    return route.fulfill({ status: 401, json: { detail: 'Sign in required' } });
  });
});

test('homepage has no horizontal overflow and keeps citizen navigation focused', async ({ page }) => {
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page).toHaveTitle(/UrbanFix/i);
    await expect(page.getByRole('button', { name: width < 1024 ? 'Report' : 'Report issue', exact: true })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
  }
  await expect(page.getByText('Community cleanup', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Email or username')).toBeVisible();
  await expect(dialog.getByLabel('Password', { exact: true })).toBeVisible();
});

test('opens and tracks a live-backed public report without guessing its ID', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Track a Report' }).click();
  await expect(page.getByRole('heading', { name: 'Track a Report' })).toBeVisible();
  await page.getByRole('button', { name: 'See public report' }).click();
  await page.getByText('Transparency & Accountability', { exact: true }).click();
  await expect(page.getByText('92% confidence')).toBeVisible();
  await expect(page.getByText('Why this priority?')).toBeVisible();
  await expect(page.getByText('Contractor sign-off')).toBeVisible();
  await page.goto('/?report=CP-E2E');
  await expect(page.getByRole('heading', { name: report.summary })).toBeVisible();
});

test('filters map reports and opens their details in place', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Explore city', exact: true }).click();
  const map = page.getByRole('region', { name: 'Public city map' });
  await expect(map).toBeVisible();
  const surface = map.locator('.urban-map-tiles');
  await expect(surface).toBeVisible();
  const size = await surface.boundingBox();
  expect(size.height).toBeGreaterThan(200);
  const vectorCanvas = surface.locator('canvas.maplibregl-canvas');
  if (await vectorCanvas.count()) {
    await expect.poll(() => vectorCanvas.evaluate(canvas => canvas.height)).toBeGreaterThan(200);
  }
  const overview = map.getByRole('complementary', { name: 'City overview' });
  await expect(overview).toBeVisible();
  await expect(overview.getByText('1 issue', { exact: true })).toBeVisible();
  await expect(overview.getByText('1 mapped', { exact: true })).toBeVisible();
  await map.getByRole('button', { name: 'Sanitation', exact: true }).click();
  await expect(overview.getByText('0 issues', { exact: true })).toBeVisible();
  await expect(overview.getByText('0 mapped', { exact: true })).toBeVisible();
  await map.getByRole('button', { name: 'Roads', exact: true }).click();
  await overview.getByRole('button', { name: /Pothole near the market/ }).click();
  const details = map.getByRole('region', { name: 'Selected report' });
  await expect(details.getByRole('heading', { name: report.summary })).toBeVisible();
  await details.getByRole('button', { name: 'Close report details' }).click();
  await expect(map.getByRole('button', { name: 'Roads', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
