import { expect, test, type Page } from './test'
import { EXAMPLE, PROFILE_KEY, blankSeed, savedProfile, seedProfile } from './seed'

// LA PREUVE DE LA PREMIÈRE VISITE — a blank household sees the product working (a real answer for an example household, framed as not theirs) under
// the hero (front-door.spec.ts holds the hero and its doors). The demo card loads its household exactly as Données does, and asks first only when
// something is already typed.

test.beforeEach(async ({ page }) => seedProfile(page, blankSeed()))

const card = (page: import('@playwright/test').Page) => page.getByRole('region', { name: 'Voyez à quoi ressemble une réponse' })

test('a blank first visit shows a real answer for an example household, with its frame', async ({ page }) => {
  await page.goto('/')
  await expect(card(page)).toBeVisible()
  await expect(card(page).getByRole('radio', { name: 'Couple, revenus moyens' })).toBeChecked()
  await expect(card(page)).toContainText('Marie')
  await expect(card(page)).toContainText('Un exemple, pas votre situation')
  // the answer is the results page's own sentence, the age drawn large
  await expect(card(page).locator('.verdict__age')).toHaveText(/\d+ ans/, { timeout: 60_000 })
  await expect(card(page).locator('.verdict__line')).toContainText('Vous pouvez')
})

test('swapping the household swaps the story and the answer', async ({ page }) => {
  await page.goto('/')
  const answer = card(page).locator('.demo__answer')
  await expect(answer.locator('.verdict__age')).toHaveText(/\d+ ans/, { timeout: 60_000 })
  const before = await answer.innerText()
  await card(page).getByRole('radio', { name: 'Une personne, petit revenu' }).click()
  await expect(card(page).getByRole('radio', { name: 'Une personne, petit revenu' })).toBeChecked()
  await expect(card(page)).toContainText('Hélène')
  await expect(answer).not.toHaveText(before, { timeout: 60_000 })
  // seven households, four of which stop early (before 50 on a good income and low spending, the house sold, the high earners, the planned life)
  await expect(card(page).getByRole('radio')).toHaveCount(7)
  await card(page).getByRole('radio', { name: 'Couple, vendre la maison' }).click()
  await expect(card(page)).toContainText('58 ans')
})

// WHOSE ANSWER IS IT. The story changes at the tap and the answer lands later: what sits in between must never be the last household's age. The page is
// watched from inside (every change of the DOM, not a moment this test hopes to catch): at each one, whose story it is, what the answer says, what the live
// region says, and how far under the answer's top the try button sits.
type Seen = { story: string; answer: string; said: string; gap: number }

const watchDemo = (page: Page) =>
  page.evaluate(() => {
    const seen: Seen[] = ((window as unknown as { __seen: Seen[] }).__seen = [])
    const demo = document.querySelector('#demo')!
    const look = () => {
      const answer = demo.querySelector('.demo__answer')!
      const buttons = [...demo.querySelectorAll('button')]
      seen.push({
        story: demo.querySelector('.field-row__hint')!.textContent!,
        answer: answer.textContent!,
        said: demo.querySelector('[aria-live="polite"]')!.textContent!,
        gap: Math.round(buttons[buttons.length - 1].getBoundingClientRect().top - answer.getBoundingClientRect().top),
      })
    }
    look()
    new MutationObserver(look).observe(demo, { subtree: true, childList: true, characterData: true, attributes: true })
  })
const seenSoFar = (page: Page) => page.evaluate(() => (window as unknown as { __seen: Seen[] }).__seen)

/** From here on, a question put to the engine is never answered: « pending » lasts as long as the test needs it. */
const holdAnswers = (page: Page) =>
  page.evaluate(() => {
    window.Worker = class {
      postMessage() {}
      terminate() {}
    } as unknown as typeof Worker
  })

test('another household’s story never sits over the last one’s age', async ({ page }) => {
  await page.goto('/')
  const line = card(page).locator('.verdict__line')
  await expect(line.locator('.verdict__age')).toHaveText(/\d+ ans/, { timeout: 60_000 })
  const oldAge = (await line.locator('.verdict__age').textContent())!
  await watchDemo(page)
  await card(page).getByRole('radio', { name: 'Une personne, petit revenu' }).click()
  await expect(card(page)).toContainText('Hélène')
  await expect(line).toHaveText(/\d+ ans\.$/, { timeout: 60_000 }) // one person: no « tous les deux »
  const landed = (await line.textContent())!

  const hers = (await seenSoFar(page)).filter((s) => s.story.includes('Hélène'))
  expect(hers.length).toBeGreaterThan(0)
  expect(hers.filter((s) => s.answer.includes(oldAge))).toEqual([])
  // the live region: nothing, then her sentence, once
  expect(hers.map((s) => s.said).filter((said, i, all) => said !== all[i - 1])).toEqual(['', landed])
})

test('two households that stop at the same age are each announced', async ({ page }) => {
  await page.goto('/')
  const age = card(page).locator('.verdict__age')
  await card(page).getByRole('radio').nth(3).click()
  await expect(age).toHaveText('57 ans', { timeout: 60_000 })
  const said = (await card(page).locator('.verdict__line').textContent())!
  await watchDemo(page)
  await card(page).getByRole('radio').nth(4).click()
  // said, silent, said again: the same words, but news
  const heard = async () => (await seenSoFar(page)).map((s) => s.said).filter((x, i, all) => x !== all[i - 1])
  await expect.poll(heard, { timeout: 60_000 }).toEqual([said, '', said])
})

test('a household already looked at has its answer at once, whatever is pending', async ({ page }) => {
  await page.goto('/')
  const age = card(page).locator('.verdict__age')
  await expect(age).toHaveText(/\d+ ans/, { timeout: 60_000 })
  const first = (await age.textContent())!
  await holdAnswers(page)
  await card(page).getByRole('radio', { name: 'Une personne, petit revenu' }).click()
  await expect(card(page).locator('.demo__answer .skeleton--verdict')).toBeVisible()
  await expect(age).toHaveCount(0)
  await card(page).getByRole('radio', { name: 'Couple, revenus moyens' }).click()
  await expect(age).toHaveText(first)
  await expect(card(page).locator('.skeleton--verdict')).toHaveCount(0)
})

for (const lang of ['fr', 'en'])
  for (const width of [360, 768, 1280])
    test(`the try button stays put while an answer is pending and when it lands — ${lang}, ${width} px`, async ({ page }) => {
      await page.addInitScript((l) => localStorage.setItem('horizon-lang', l), lang)
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/')
      const demo = page.locator('#demo')
      await expect(demo.locator('.verdict__age')).toHaveText(/\d/, { timeout: 60_000 })
      await page.evaluate(() => document.fonts.ready)
      await watchDemo(page)
      await demo.getByRole('radio').nth(5).click()
      await expect(demo.locator('.field-row__hint')).toContainText('Hélène')
      await expect(demo.locator('.verdict__age')).toHaveText(/\d/, { timeout: 60_000 })
      const seen = await seenSoFar(page)
      expect(seen.some((s) => s.said === '')).toBe(true) // it did wait
      expect([...new Set(seen.map((s) => s.gap))]).toHaveLength(1)
    })

test('« Essayer avec ce ménage » on a blank profile loads the example and opens the results — with no dialog', async ({ page }) => {
  await page.goto('/')
  await expect(card(page).locator('.verdict__age')).toHaveText(/\d+ ans/, { timeout: 60_000 })
  await card(page).getByRole('button', { name: 'Essayer avec ce ménage' }).click()
  await expect(page).toHaveURL(/\/resultats/)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.locator('.verdict__line')).toBeVisible({ timeout: 60_000 })
  await expect.poll(async () => (await savedProfile(page)).household.persons.map((p: { id: string }) => p.id)).toEqual(['self', 'spouse'])
})

test('with something already typed, loading the example asks first — and « Annuler » leaves the profile alone', async ({ page }) => {
  // a typed income, a spending still missing: the profile is not ready (the demo card shows) but it holds something worth a question
  const seed = blankSeed() as { household: { persons: { salaryToday: number }[] }; confirmed: string[] }
  seed.household.persons[0].salaryToday = 50_000
  seed.confirmed = ['self:salary']
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PROFILE_KEY, JSON.stringify(seed)])
  await page.goto('/')
  await card(page).getByRole('button', { name: 'Essayer avec ce ménage' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('sera remplacé')
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect((await savedProfile(page)).household.persons[0].salaryToday).toBe(50_000)
})

test('a ready household sees neither the demo nor the doors', async ({ page }) => {
  // (the file's beforeEach seeded a blank one; this init script runs after it and puts a real profile in place, as onboarding.spec.ts does.)
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PROFILE_KEY, JSON.stringify(EXAMPLE)])
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Voir ma réponse' })).toBeVisible()
  await expect(card(page)).toHaveCount(0)
  await expect(page.locator('.welcome__door')).toHaveCount(0)
})

test('on a phone the demo card and the doors fit the screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  await expect(card(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('the showcase has a couple that retires before 50 — a good income and spending kept low — second, right after the average couple', async ({ page }) => {
  await page.goto('/')
  const radios = card(page).getByRole('radio')
  await expect(radios.nth(1)).toHaveText(/Couple, retraite avant 50 ans/)
  await radios.nth(1).click()
  await expect(card(page)).toContainText('Juliette')
  await expect(card(page).locator('.verdict__age')).toHaveText(/4\d ans/, { timeout: 60_000 })
})
