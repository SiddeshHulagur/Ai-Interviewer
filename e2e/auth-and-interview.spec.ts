import { test, expect } from '@playwright/test';

// This spec assumes dev server serves client at 5173 and API proxied or same origin

test.describe('Auth + Interview UI', () => {
  test('redirects unauthenticated -> login, then flows to chat', async ({ page }) => {
    await page.goto('/');
    // Should redirect to login because protected route
    await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();

    // Perform login (auto-register path)
    await page.getByLabel('Email').fill('uiuser@example.com');
    await page.getByRole('button', { name: 'Continue' }).click();

    // Arrives at shell
    await expect(page.getByText('AI Interviewer')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finalize' })).toBeVisible();
  });
});
