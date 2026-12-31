import { describe, expect, it } from 'vitest'
import { localDay } from './today.ts'

describe('localDay', () => {
  it('pads a single-digit month and day', () => {
    expect(localDay(new Date(2026, 2, 5, 12))).toBe('2026-03-05')
  })

  it('keeps December 31 late in the evening', () => {
    expect(localDay(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12-31')
  })
})
