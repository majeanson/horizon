import { expect, test } from './test'
import { seedProfile } from './seed'

// The backup nudge speaks up after an HOUR of typing that no copy has left the device, and Profil always says when the last copy was made.

test.describe('the notice', () => {
  test('an hour of unsaved typing raises it on any page but the settings; one tap makes the copy and puts it away', async ({ page }) => {
    await seedProfile(page)
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('backup-seeded')) {
        sessionStorage.setItem('backup-seeded', '1')
        localStorage.setItem('horizon-unbacked-since', String(Date.now() - 2 * 3600 * 1000))
      }
    })
    await page.goto('/hypotheses')
    await expect(page.getByText(/depuis plus d’une heure sans en garder de copie/)).toBeVisible()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Sauvegarder une copie' }).click()
    expect((await download).suggestedFilename()).toMatch(/^horizon-\d{4}-\d{2}-\d{2}\.json$/)
    await expect(page.getByText(/depuis plus d’une heure/)).toHaveCount(0)
  })

  test('twenty minutes is not enough to nag', async ({ page }) => {
    await seedProfile(page)
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('backup-seeded')) {
        sessionStorage.setItem('backup-seeded', '1')
        localStorage.setItem('horizon-unbacked-since', String(Date.now() - 20 * 60 * 1000))
      }
    })
    await page.goto('/hypotheses')
    await expect(page.getByRole('heading', { name: 'Hypothèses', level: 1 })).toBeVisible()
    await expect(page.getByText(/depuis plus d’une heure/)).toHaveCount(0)
  })
})

test.describe('with two hours of typing and no copy', () => {
  const due = /depuis plus d’une heure sans en garder de copie/

  test.beforeEach(async ({ page }) => {
    await seedProfile(page)
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('backup-seeded')) {
        sessionStorage.setItem('backup-seeded', '1')
        localStorage.setItem('horizon-unbacked-since', String(Date.now() - 2 * 3600 * 1000))
      }
    })
    // The notice is up before the act, so its absence afterwards means something.
    await page.goto('/hypotheses')
    await expect(page.getByText(due)).toBeVisible()
  })

  test('« tout effacer » puts the notice away: a blank plan has nothing to keep', async ({ page }) => {
    await page.goto('/donnees')
    await page.getByRole('button', { name: 'Tout effacer' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Tout effacer' }).click()
    await expect.poll(() => page.evaluate(() => localStorage.getItem('horizon-profile'))).toBeNull()
    await page.goto('/hypotheses')
    await expect(page.getByRole('heading', { name: 'Hypothèses', level: 1 })).toBeVisible()
    await expect(page.getByText(due)).toHaveCount(0)
  })

  test('restoring a file puts it away too: the person holds that very file', async ({ page }) => {
    await page.goto('/donnees?copie=restore')
    const text = await page.evaluate(() => localStorage.getItem('horizon-profile')!)
    await page.locator('input[type=file]').setInputFiles({ name: 'horizon.json', mimeType: 'application/json', buffer: Buffer.from(text) })
    await page.getByRole('alertdialog').getByRole('button', { name: 'Restaurer' }).click()
    await expect(page.getByRole('button', { name: 'Rétablir l’ancien profil' })).toBeVisible()
    await page.goto('/hypotheses')
    await expect(page.getByRole('heading', { name: 'Hypothèses', level: 1 })).toBeVisible()
    await expect(page.getByText(due)).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('horizon-last-export'))).toBeNull()
  })
})

test('Profil says when the last copy was made — « jamais » first, today after one tap', async ({ page }) => {
  await seedProfile(page)
  await page.goto('/profil?form=1')
  await expect(page.getByText(/Dernière copie de sauvegarde\s: jamais/)).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Sauvegarder maintenant' }).click()
  await download
  await expect(page.getByText(/Dernière copie de sauvegarde\s: \d{1,2}(er)? \S+ \d{4}\./)).toBeVisible()
})

test.describe('8:30 p.m. on New Year’s Eve in Québec, already 2027 in UTC', () => {
  test.use({ timezoneId: 'America/Toronto', clockAt: '2027-01-01T01:30:00Z' })

  test('the copy is named for the person’s own day, the one Profil shows', async ({ page }) => {
    await seedProfile(page)
    await page.goto('/profil?form=1')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Sauvegarder maintenant' }).click()
    expect((await download).suggestedFilename()).toBe('horizon-2026-12-31.json')
    await expect(page.getByText(/Dernière copie de sauvegarde\s: 31 décembre 2026\./)).toBeVisible()
  })
})
