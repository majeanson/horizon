// The one place the app reads the clock. The engine never does (it takes `today` as an input), so a
// profile is projected from « now » only because THIS function says what now is.
export function today(): { year: number; month: number } {
  const d = new Date()
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

/** The day `d` falls on where the person is, as YYYY-MM-DD. Not `toISOString()`: that is the UTC day, already tomorrow
 *  on a Québec evening. Keep this module free of imports: ErrorBoundary relies on it. */
export const localDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
