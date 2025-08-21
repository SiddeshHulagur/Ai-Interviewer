import { test, expect } from '@playwright/test';

test('loads home and toggles modes', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('AI Interviewer')).toBeVisible();

  // Chat mode visible by default
  await expect(page.getByRole('button', { name: 'Finalize' })).toBeVisible();

  // Switch to Video
  await page.getByRole('button', { name: 'Video' }).click();
  await expect(page.getByRole('button', { name: 'Start Talking' })).toBeVisible();
});

// Basic healthcheck to the API via proxy
test('health endpoint responds', async ({ page, request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body).toHaveProperty('status', 'ok');
});
