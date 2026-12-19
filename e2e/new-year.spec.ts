import { expect, test, type Page } from './test'
import { seedProfile } from './seed'

// THE APP ON THE FIRST DAYS OF A YEAR IT HAS NO FIGURES FOR. Every other spec lives in December 2026 (e2e/test.ts); this one
// lives in January 2027, when params/index.ts knows only 2026 and projects it. The answer must still come, say plainly
// that the figures are projected — naming both years — and no page may throw. No exact age here: the figures moving with
// the year is the point of the pin, not something to hold.

test.use({ clockAt: '2027-01-05T12:00:00-05:00' })

function pageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}

test('in January 2027, Résultats answers and says the 2026 figures are projected; Profil and Hypothèses open', async ({ page }) => {
  const errors = pageErrors(page)
  await seedProfile(page)
  expect(await page.evaluate(() => new Date().getFullYear())).toBe(2027)

  await page.goto('/resultats')
  await expect(page.locator('.verdict__line')).toContainText(/Vous pouvez prendre votre retraite à \d+ ans/, { timeout: 60_000 })
  // the provenance is a warning now, in view — not folded under « Barèmes utilisés »
  const note = page.getByText(/Les barèmes de 2027 ne sont pas encore dans Horizon\s: ceux de 2026 sont projetés avec l’inflation\./)
  await expect(note).toBeVisible()
  await expect(note).toContainText('2026')
  await expect(note).toContainText('2027')
  await expect(page.getByText('Barèmes utilisés', { exact: true })).toHaveCount(0)

  await page.goto('/profil')
  await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible()
  await page.goto('/hypotheses')
  await expect(page.getByRole('heading', { level: 1, name: 'Hypothèses' })).toBeVisible()

  expect(errors).toEqual([])
})
