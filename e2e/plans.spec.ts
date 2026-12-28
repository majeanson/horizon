import { expect, test } from './test'
import { EXAMPLE, savedProfile, seedProfile } from './seed'

// « MES PLANS »: named versions of the whole plan, kept in the profile.

test.beforeEach(async ({ page }) => seedProfile(page, EXAMPLE))

test('keep a plan, change the profile, open the plan again: the figures come back, and the plan is still kept', async ({ page }) => {
  await page.goto('/donnees')
  await page.getByRole('textbox', { name: 'Nom du plan' }).fill('Base')
  await page.getByRole('button', { name: 'Garder ce plan' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Base' }).first()).toBeVisible()
  await expect(page.getByText('C’est ce que vous voyez maintenant')).toBeVisible()
  await expect.poll(async () => (await savedProfile(page)).plans.length).toBe(1)

  await page.goto('/hypotheses?bloc=tout')
  await page.getByRole('tab', { name: 'Mauvais départ' }).click()
  await expect.poll(async () => (await savedProfile(page)).assumptions.marketPath.preset).toBe('badStart')

  await page.goto('/donnees')
  await expect(page.getByText('C’est ce que vous voyez maintenant')).toHaveCount(0)
  await page.getByRole('button', { name: 'Ouvrir — Base' }).click()
  await page.getByRole('button', { name: 'Ouvrir ce plan' }).click()
  await expect.poll(async () => (await savedProfile(page)).assumptions.marketPath.preset).toBe('smooth')
  await expect.poll(async () => (await savedProfile(page)).plans.map((p: { name: string }) => p.name)).toEqual(['Base'])
  // the page offers to undo what the opening replaced
  await expect(page.getByRole('button', { name: /Rétablir|rétablir/ })).toBeVisible()
})

test('removing a plan asks first, and says what is lost', async ({ page }) => {
  await page.goto('/donnees')
  await page.getByRole('textbox', { name: 'Nom du plan' }).fill('Essai')
  await page.getByRole('button', { name: 'Garder ce plan' }).click()
  await page.getByRole('button', { name: 'Retirer — Essai' }).click()
  await expect(page.getByText('ce qu’il contenait est perdu')).toBeVisible()
  await page.getByRole('button', { name: 'Retirer', exact: true }).last().click()
  await expect.poll(async () => (await savedProfile(page)).plans.length).toBe(0)
})

type KeptPlan = { name: string; profile: { assumptions: { marketPath: { preset: string } } } }

test('a name already taken by other figures asks before replacing: a no changes nothing and leaves the name typed, a yes replaces', async ({ page }) => {
  const name = page.getByRole('textbox', { name: 'Nom du plan' })
  const keep = page.getByRole('button', { name: 'Garder ce plan' })
  const dialog = page.getByRole('alertdialog')
  const kept = async () => (await savedProfile(page)).plans.map((p: KeptPlan) => [p.name, p.profile.assumptions.marketPath.preset])

  await page.goto('/donnees')
  await name.fill('Base')
  await keep.click()
  await expect.poll(kept).toEqual([['Base', 'smooth']])

  await page.goto('/hypotheses?bloc=tout')
  await page.getByRole('tab', { name: 'Mauvais départ' }).click()
  await expect.poll(async () => (await savedProfile(page)).assumptions.marketPath.preset).toBe('badStart')

  await page.goto('/donnees')
  await name.fill('Base')
  await name.press('Enter')
  await expect(dialog.getByText('ce qu’il contenait est perdu')).toBeVisible()
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(name).toHaveValue('Base')
  expect(await kept()).toEqual([['Base', 'smooth']])

  await keep.click()
  await dialog.getByRole('button', { name: 'Remplacer' }).click()
  await expect(page.getByText('Plan « Base » mis à jour.')).toBeVisible()
  await expect(name).toHaveValue('')
  await expect.poll(kept).toEqual([['Base', 'badStart']])
})

test('a new name, or the same name over the same figures, is kept without a question', async ({ page }) => {
  const name = page.getByRole('textbox', { name: 'Nom du plan' })
  await page.goto('/donnees')
  for (const submit of [() => page.getByRole('button', { name: 'Garder ce plan' }).click(), () => name.press('Enter')]) {
    await name.fill('Base')
    await submit()
    // the box empties only once the plan is kept: a dialog would have left the name in it
    await expect(name).toHaveValue('')
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(page.getByText('Plan « Base » gardé.')).toBeVisible()
  }
  await expect.poll(async () => (await savedProfile(page)).plans.map((p: KeptPlan) => p.name)).toEqual(['Base'])
})
