import { expect, test } from './test'
import { EXAMPLE, savedProfile, seedProfile } from './seed'

// JANUARY, AND THE RELEVÉ STOPS A YEAR SHORT. The example's histories end in 2025: in January 2027 the engine estimates 2026 from the salary
// (engine/yearJustEnded.ts), and the earnings list says so until the person types a figure for it, a 0 included. Nothing is written in the profile.

test.use({ clockAt: '2027-01-05T12:00:00-05:00' })

test('the list says 2026 is estimated from the salary, until 2026 is typed', async ({ page }) => {
  await seedProfile(page, EXAMPLE)
  await page.goto('/profil?bloc=tout')
  const section = page.locator('.persons .profile-section', { hasText: 'Revenus de travail admissibles par année' }).first()
  const line = section.getByText('2026 n’est pas encore saisie : on l’estime d’après votre salaire.')
  const box = section.getByRole('textbox', { name: 'Revenus admissibles de 2026' })
  await expect(line).toBeVisible()
  await expect(box).toHaveValue('')
  expect((await savedProfile(page)).household.persons[0].earningsHistory).not.toHaveProperty('2026')

  await box.fill('81000')
  await box.blur()
  await expect(line).toHaveCount(0)

  await box.fill('')
  await box.blur()
  await expect(line).toBeVisible()

  await box.fill('0')
  await box.blur()
  await expect(line).toHaveCount(0)
  await expect.poll(async () => (await savedProfile(page)).household.persons[0].earningsHistory['2026']).toBe(0)
})
