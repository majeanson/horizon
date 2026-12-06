import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { openTags, readScanned } from '../src/lib/buildGuardScan'
import { isHtmlFallbackForNonRoute, neverAClientRoute } from './notAPage'

const HTML = 'text/html; charset=utf-8'

describe('worker/notAPage', () => {
  it.each([
    '/config.env',
    '/sample.env',
    '/dev.env',
    '/README.md',
    '/CLAUDE.md',
    '/AGENTS.md',
    '/undefined',
    '/null',
    '/.git/config',
    '/.env',
    '/a/b/wp-login.php',
    '/x/.hidden/y',
    // the four probes Cloudflare's log showed still getting the shell
    '/webroot/index.php/_environment',
    '/_environment',
    '/_ignition/execute-solution',
    '/%22/:id',
    // each character on its own, raw and encoded
    '/a:b',
    '/%3Cscript%3E',
    '/%3cx',
    '/x%3E',
    '/a/b.c/d',
    '/dev/_x',
  ])('%s is a 404 when the assets layer answered with the shell', (p) => expect(isHtmlFallbackForNonRoute(p, HTML)).toBe(true))
  it.each(['/', '/resultats', '/profil', '/hypotheses', '/decider', '/fiche', '/glossaire', '/donnees', '/dev/kit', '/partage', '/og/scenario', '/resultats/'])(
    '%s stays a page',
    (p) => expect(isHtmlFallbackForNonRoute(p, HTML)).toBe(false),
  )
  it('leaves a real file alone: its response is not HTML', () => {
    expect(isHtmlFallbackForNonRoute('/manifest.webmanifest', 'application/manifest+json')).toBe(false)
    expect(isHtmlFallbackForNonRoute('/og/generic.png', 'image/png')).toBe(false)
    expect(isHtmlFallbackForNonRoute('/robots.txt', 'text/plain')).toBe(false)
    expect(isHtmlFallbackForNonRoute('/version.json', null)).toBe(false)
  })
  it('matches only the exact words undefined/null', () => {
    expect(neverAClientRoute('/undefinedx')).toBe(false)
    expect(neverAClientRoute('/dev/undefined')).toBe(false)
  })

  // A route added later that the rule would swallow (a dot, a leading « _ », a colon) fails here,
  // not in production as a 404 on a real page.
  it('never swallows a route declared in src/router.tsx', () => {
    const src = readScanned(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'router.tsx'))
    const routes = openTags(src, 'Route')
      .map((tag) => /\bpath="([^"]*)"/.exec(tag)?.[1])
      .filter((p): p is string => p !== undefined && p !== '*')
      .map((p) => (p.startsWith('/') ? p : '/' + p))
    expect(routes.length).toBeGreaterThanOrEqual(10)
    expect(routes).toContain('/profil')
    expect(routes).toContain('/dev/kit')
    for (const r of routes) {
      const slash = r.endsWith('/') ? r : r + '/'
      for (const p of [r, slash]) {
        expect(neverAClientRoute(p), p).toBe(false)
        // index.ts tests the pathname of the full URL: a share link's query must not change it
        const withQuery = new URL('https://horizon.test' + p + '?age=62&foyer=couple&l=fr').pathname
        expect(neverAClientRoute(withQuery), withQuery).toBe(false)
        expect(neverAClientRoute(p + '?age=62&foyer=couple&l=fr'), p + '?…').toBe(false)
      }
    }
  })
})
