import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openTags, readScanned } from '../src/lib/buildGuardScan'
import worker from './index'
import { isHtmlFallbackForNonRoute, KNOWN_FIRST_SEGMENTS, neverAClientRoute, unknownFirstSegment } from './notAPage'

const HTML = 'text/html; charset=utf-8'
const SHELL = '<!doctype html><title>Horizon</title>'

// The routes src/router.tsx declares, as absolute paths (read once for every test below that needs them).
function routerPaths(): string[] {
  const src = readScanned(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'router.tsx'))
  return openTags(src, 'Route')
    .map((tag) => /\bpath="([^"]*)"/.exec(tag)?.[1])
    .filter((p): p is string => p !== undefined && p !== '*')
    .map((p) => (p.startsWith('/') ? p : '/' + p))
}

// The assets layer as Cloudflare runs it with not_found_handling = "single-page-application": a real file keeps its type, anything else gets the
// shell with a 200. Its headers are immutable, as they are at the edge (the 500 of 2026-12-04 came from writing to them).
const FILES: Record<string, string> = {
  '/robots.txt': 'text/plain',
  '/sw.js': 'text/javascript',
  '/version.json': 'application/json',
  '/manifest.webmanifest': 'application/manifest+json',
  '/og/generic.png': 'image/png',
}
const immutable = (res: Response) => {
  const frozen = new Headers(res.headers)
  for (const name of ['append', 'set', 'delete'] as const)
    frozen[name] = () => {
      throw new TypeError("Can't modify immutable headers.")
    }
  Object.defineProperty(res, 'headers', { value: frozen })
  return res
}
const ASSETS = {
  fetch: async (req: Request) => {
    const type = FILES[new URL(req.url).pathname]
    return immutable(type ? new Response('file', { status: 200, headers: { 'content-type': type } }) : new Response(SHELL, { status: 200, headers: { 'content-type': HTML } }))
  },
} as unknown as Fetcher
// Node has no HTMLRewriter (the front door and /partage rewrite the shell): hand the response through.
class PassThroughRewriter {
  on() {
    return this
  }
  transform(res: Response) {
    return res
  }
}
const serve = (path: string, method = 'GET') => worker.fetch(new Request('https://horizon.test' + path, { method }), { ASSETS })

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
    const routes = routerPaths()
    expect(routes.length).toBeGreaterThanOrEqual(10)
    expect(routes).toContain('/profil')
    expect(routes).toContain('/dev/kit')
    for (const r of routes) {
      const slash = r.endsWith('/') ? r : r + '/'
      // the list of known first segments must name every top-level route, or that page answers 404
      expect(KNOWN_FIRST_SEGMENTS.has(r.split('/')[1]), `${r}: its first segment is missing from KNOWN_FIRST_SEGMENTS`).toBe(true)
      for (const p of [r, slash, r.toUpperCase()]) {
        expect(unknownFirstSegment(p), p).toBe(false)
        expect(neverAClientRoute(p), p).toBe(false)
        // index.ts tests the pathname of the full URL: a share link's query must not change it
        const withQuery = new URL('https://horizon.test' + p + '?age=62&foyer=couple&l=fr').pathname
        expect(neverAClientRoute(withQuery), withQuery).toBe(false)
        expect(neverAClientRoute(p + '?age=62&foyer=couple&l=fr'), p + '?…').toBe(false)
      }
    }
  })

  // Through the Worker itself, against an assets layer that answers like Cloudflare's.
  describe('the Worker', () => {
    afterEach(() => void vi.unstubAllGlobals())

    it.each(['/vendor/', '/node_modules/', '/a-propos', '/wp-admin/', '/health', '/A-Propos/x'])('%s gets the shell, with a 404', async (p) => {
      for (const method of ['GET', 'HEAD']) {
        const res = await serve(p, method)
        expect(res.status, `${method} ${p}`).toBe(404)
        expect(res.headers.get('content-type')).toBe(HTML)
        expect(res.headers.get('content-security-policy')).toContain("default-src 'self'")
        if (method === 'GET') expect(await res.text()).toBe(SHELL)
      }
    })
    it('keeps the plain-text 404 for the probe shapes', async () => {
      for (const p of ['/config.env', '/_environment', '/undefined', '/assets/gone.js']) {
        const res = await serve(p)
        expect(res.status, p).toBe(404)
        expect(res.headers.get('content-type'), p).toBe('text/plain')
      }
    })
    it('answers every page with a 200', async () => {
      vi.stubGlobal('HTMLRewriter', PassThroughRewriter)
      const pages = [...routerPaths(), '/', '/dev/kit', '/Profil', '/profil/', '/partage?age=62&foyer=couple&l=fr', '/resultats?v=adjust']
      for (const p of pages) {
        const res = await serve(p)
        expect(res.status, p).toBe(200)
        expect(await res.text(), p).toBe(SHELL)
      }
    })
    it('serves the share card, not a 404', async () => {
      const og = { fetch: async () => immutable(new Response('png', { status: 200, headers: { 'content-type': 'image/png' } })) } as unknown as Fetcher
      const res = await worker.fetch(new Request('https://horizon.test/og/scenario?age=62&foyer=couple&l=fr'), { ASSETS: og })
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('image/png')
    })
    it('leaves real files alone', async () => {
      for (const [p, type] of Object.entries(FILES)) {
        const res = await serve(p)
        expect(res.status, p).toBe(200)
        expect(res.headers.get('content-type'), p).toBe(type)
      }
    })
  })
})
