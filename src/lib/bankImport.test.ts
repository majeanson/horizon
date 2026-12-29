import { describe, expect, it } from 'vitest'
import { BANK_IMPORT_COPY } from './bankImportCopy.ts'
import { dateOrderOf, decodeBankFile, NOT_SPENDING, parseBankDate, readBank, readBankFiles, summarize, totalOf, type BankRow } from './bankImport.ts'

// A bank's export, read on the device: the columns found by name, the sign of an amount read the way that export writes it, the last twelve complete months counted by
// category, and what is not household spending left unticked. The fixtures are made up; no real statement is committed.

const row = (year: number, month: number, day: number, category: string, amount: number): BankRow => ({ year, month, day, description: category, category, amount })

describe('the dates a bank writes', () => {
  it('reads ISO, day-first, spelled-out French and English', () => {
    expect(parseBankDate('2026-10-07')).toEqual({ year: 2026, month: 10, day: 7 })
    expect(parseBankDate('2026/10/07')).toEqual({ year: 2026, month: 10, day: 7 })
    expect(parseBankDate('07/10/2026')).toEqual({ year: 2026, month: 10, day: 7 }) // day first: the Canadian-French reading
    expect(parseBankDate('13/10/2026')).toEqual({ year: 2026, month: 10, day: 13 })
    expect(parseBankDate('10/13/2026')).toEqual({ year: 2026, month: 10, day: 13 }) // the second figure cannot be a month: it is month first
    expect(parseBankDate('7 octobre 2026')).toEqual({ year: 2026, month: 10, day: 7 })
    expect(parseBankDate('27 août 2026')).toEqual({ year: 2026, month: 8, day: 27 })
    expect(parseBankDate('Oct 7, 2026')).toEqual({ year: 2026, month: 10, day: 7 })
    expect(parseBankDate('sept. 3 2026')).toEqual({ year: 2026, month: 9, day: 3 })
  })

  it('refuses what is not a date', () => {
    for (const t of ['', 'Total', '2026-13-01', '2026-00-10', '32/01/2026', 'octobre', '12']) expect(parseBankDate(t), t).toBeNull()
  })
})

describe('reading an export', () => {
  it('finds the columns by name, in any order, with a semicolon: a signed amount, money out negative', () => {
    const csv = 'Catégorie;Montant;Date;Description\nÉpicerie;-45,20;2026-01-15;IGA\nRevenus;2 837,42;2026-01-16;Paie\n'
    const r = readBank(csv)
    expect(r.rows).toEqual([
      { year: 2026, month: 1, day: 15, description: 'IGA', category: 'Épicerie', amount: -45.2 },
      { year: 2026, month: 1, day: 16, description: 'Paie', category: 'Revenus', amount: 2837.42 },
    ])
    expect(r.skipped).toBe(0)
  })

  it('reads separate debit and credit columns, with a comma and English names', () => {
    const csv = 'Date,Payee,Category,Withdrawal,Deposit\n2026-02-01,Rent,Housing,1200.00,\n2026-02-02,Pay,Income,,3000.00\n'
    expect(readBank(csv).rows.map((x) => x.amount)).toEqual([-1200, 3000])
  })

  it('reads an export that marks money IN with a plus and leaves money out unsigned', () => {
    const csv = 'Date\tDescription\tCatégorie\tMontant\n7 octobre 2026\tNutritek\tRevenus\t+3 129,15 $\n5 octobre 2026\tProvigo\tÉpicerie\t10,35 $\n'
    expect(readBank(csv).rows.map((x) => x.amount)).toEqual([3129.15, -10.35])
  })

  it('with minus signs elsewhere in the file, an unsigned amount is money in', () => {
    const csv = 'Date,Description,Montant\n2026-03-01,Pay,2000\n2026-03-02,Shop,-35.5\n'
    expect(readBank(csv).rows.map((x) => x.amount)).toEqual([2000, -35.5])
  })

  it('reads parentheses and a trailing minus as money out', () => {
    const csv = 'Date,Description,Montant\n2026-03-01,A,(12.00)\n2026-03-02,B,7.50-\n2026-03-03,C,+4.00\n'
    expect(readBank(csv).rows.map((x) => x.amount)).toEqual([-12, -7.5, 4])
  })

  it('keeps a quoted description that holds the delimiter and a line break', () => {
    const csv = 'Date,Description,Catégorie,Montant\n2026-03-01,"Gouv. du Canada,\nCanada",Revenus,"+1 000,50"\n'
    const r = readBank(csv)
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0].description).toBe('Gouv. du Canada, Canada')
    expect(r.rows[0].amount).toBe(1000.5)
  })

  it('reads a doubled quote inside a quoted description as a quote, and Windows line breaks like any other', () => {
    const csv = 'Date,Description,Montant\r\n2026-03-01,"Café ""Chez Léo""",-12.00\r\n2026-03-02,Shop,-3.00\r\n'
    const r = readBank(csv)
    expect(r.rows.map((x) => x.description)).toEqual(['Café "Chez Léo"', 'Shop'])
    expect(r.rows.map((x) => x.amount)).toEqual([-12, -3])
  })

  it('skips what is not a transaction and counts it, and finds a header below a title', () => {
    const csv = 'Mon compte\nHistorique\n\nDate,Description,Montant\n2026-04-01,Shop,-10\nTotal,,-10\n2026-99-01,Bad,-5\n'
    const r = readBank(csv)
    expect(r.rows).toHaveLength(1)
    expect(r.skipped).toBe(2)
  })

  it('with no category column, the description is the category (cut to forty characters)', () => {
    const r = readBank('Date,Description,Montant\n2026-04-01,A very long merchant name that goes on and on and on,-10\n')
    expect(r.rows[0].category).toBe('A very long merchant name that goes on a')
  })

  it('reads nothing from text with no date and no amount column, and says so by skipping all of it', () => {
    const r = readBank('Hello\nworld\n')
    expect(r.rows).toEqual([])
    expect(r.skipped).toBeGreaterThan(0)
    expect(readBank('').rows).toEqual([])
  })
})

describe('what a year of spending is', () => {
  const spend = (months: number[], category: string, amount: number, year = 2026): BankRow[] => months.map((m) => row(year, m, 28, category, -amount))

  it('is the last twelve complete months by category: money out less refunds, biggest first', () => {
    const rows = [...spend([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'Épicerie', 500), ...spend([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'Auto', 100), row(2026, 6, 20, 'Auto', 240)]
    const s = summarize(rows)!
    expect(s.months).toBe(12)
    expect(s.groups.map((g) => [g.name, g.annual])).toEqual([
      ['Épicerie', 6000],
      ['Auto', 960], // 1 200 of purchases less the 240 refund
    ])
    expect(s.from).toEqual({ year: 2026, month: 1 })
    expect(s.to).toEqual({ year: 2026, month: 12 })
  })

  it('leaves out a last month still in progress (it stops before the 25th) and keeps one that runs to the end', () => {
    const base = spend([1, 2, 3], 'A', 100)
    const progress = summarize([...base, row(2026, 4, 12, 'A', -999)])!
    expect(progress.to).toEqual({ year: 2026, month: 3 })
    expect(progress.groups[0].annual).toBeCloseTo(1200, 6)
    const whole = summarize([...base, row(2026, 4, 28, 'A', -100)])!
    expect(whole.to).toEqual({ year: 2026, month: 4 })
  })

  it('keeps twelve months at most, the latest ones', () => {
    const rows = [...spend(Array.from({ length: 12 }, (_, i) => i + 1), 'A', 100, 2025), ...spend(Array.from({ length: 12 }, (_, i) => i + 1), 'A', 200, 2026)]
    const s = summarize(rows)!
    expect(s.months).toBe(12)
    expect(s.from).toEqual({ year: 2026, month: 1 })
    expect(s.groups[0].annual).toBe(2400)
  })

  it('with fewer than twelve months, scales to a year and says how many months it rests on', () => {
    const s = summarize(spend([1, 2, 3, 4], 'A', 100))!
    expect(s.months).toBe(4)
    expect(s.groups[0].annual).toBeCloseTo(1200, 6) // 400 over four months → 1 200 a year
  })

  it('counts a month with no transaction in a category as a month all the same', () => {
    const s = summarize([row(2026, 1, 10, 'Voyage', -1200), ...spend([1, 2, 3, 4, 5, 6], 'Épicerie', 100)])!
    expect(s.months).toBe(6)
    expect(s.groups.find((g) => g.name === 'Voyage')!.annual).toBeCloseTo(2400, 6)
  })

  it('drops a group that is money in (income, refunds beyond spending) and has nothing for an empty export', () => {
    const s = summarize([...spend([1, 2, 3], 'A', 100), row(2026, 1, 15, 'Paie', 3000), row(2026, 2, 15, 'Paie', 3000), row(2026, 3, 15, 'Paie', 3000)])!
    expect(s.groups.map((g) => g.name)).toEqual(['A'])
    expect(summarize([])).toBeNull()
  })

  it('ticks by default what is spending, and not what moves money, pays a card, is income, the mortgage, tax or saving', () => {
    for (const name of ['Épicerie', 'Restaurants', 'Assurance', 'Factures et services', 'Pharmacie', 'Carburant et essence', 'Housing', 'Argent comptant']) expect(NOT_SPENDING.test(name), name).toBe(false)
    for (const name of ['Transfert', 'Virement INTERAC', 'Paiement carte de crédit', 'Credit card payment', 'Revenus', 'Income', 'Hypothèque', 'Mortgage', 'Impôt', 'Taxes', 'REER', 'CELI', 'Placements', 'Épargne']) expect(NOT_SPENDING.test(name), name).toBe(true)
    const s = summarize([...spend([1, 2], 'Épicerie', 100), ...spend([1, 2], 'Transfert', 4000)])!
    expect(Object.fromEntries(s.groups.map((g) => [g.name, g.include]))).toEqual({ Transfert: false, Épicerie: true })
  })

  it('totals the ticked groups', () => {
    const s = summarize([...spend([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'A', 100), ...spend([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'B', 50)])!
    expect(totalOf(s.groups, new Set(['A']))).toBe(1200)
    expect(totalOf(s.groups, new Set(['A', 'B']))).toBe(1800)
    expect(totalOf(s.groups, new Set())).toBe(0)
  })
})

describe('the words', () => {
  it('say what they are given, in both languages', () => {
    for (const lang of ['fr', 'en'] as const) {
      const c = BANK_IMPORT_COPY[lang]
      expect(c.found(10, 'A', 'B', 3)).toContain('10')
      expect(c.total('T', 'M')).toContain('T')
      expect(c.total('T', 'M')).toContain('M')
      for (const k of ['open', 'hint', 'label', 'placeholder', 'file', 'nothing', 'tipMortgage', 'apply', 'applied'] as const) expect(typeof c[k] === 'string' ? (c[k] as string).trim() : 'x', `${lang} ${k}`).not.toBe('')
    }
    expect(BANK_IMPORT_COPY.fr.hint).not.toBe(BANK_IMPORT_COPY.en.hint)
  })
})

describe('the bytes of an opened file', () => {
  /** The accented letters of these fixtures as Windows-1252 writes them, one byte each: spelled out, never taken from a UTF-8 string. */
  const ANSI: Record<string, number> = { é: 0xe9, è: 0xe8, É: 0xc9 }
  const windows1252 = (text: string) =>
    Uint8Array.from([...text], (ch) => {
      const byte = ANSI[ch] ?? ch.charCodeAt(0)
      if (byte > 0xff || (byte > 0x7f && !(ch in ANSI))) throw new Error(`no byte given for « ${ch} »`)
      return byte
    })
  const utf8 = (text: string) => new TextEncoder().encode(text)

  const DEBIT_CREDIT = 'Date;Description;Débit;Crédit\r\n2026-01-05;Café;12,50;\r\n2026-01-28;Paie;;2000,00\r\n'
  const CATEGORIES = 'Date;Description;Catégorie;Montant\r\n2026-01-05;IGA;Épicerie;-300,00\r\n2026-01-28;Caisse;Hypothèque;-1000,00\r\n'

  it('reads a Windows-1252 debit and credit export: the columns are found and the accents kept', () => {
    const rows = readBank(decodeBankFile(windows1252(DEBIT_CREDIT))).rows
    expect(rows.map((r) => [r.description, r.amount])).toEqual([['Café', -12.5], ['Paie', 2000]])
  })

  it('reads a Windows-1252 export by category, the mortgage left out, with the groups and total of its UTF-8 twin', () => {
    const s = summarize(readBank(decodeBankFile(windows1252(CATEGORIES))).rows)!
    expect(s.groups.map((g) => [g.name, g.annual, g.include])).toEqual([
      ['Hypothèque', 12000, false],
      ['Épicerie', 3600, true],
    ])
    expect(totalOf(s.groups, new Set(s.groups.filter((g) => g.include).map((g) => g.name)))).toBe(3600)
    expect(s).toEqual(summarize(readBank(decodeBankFile(utf8(CATEGORIES))).rows))
  })

  it('reads UTF-8 as it is, and drops a BOM', () => {
    expect(decodeBankFile(utf8(CATEGORIES))).toBe(CATEGORIES)
    expect(decodeBankFile(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8(CATEGORIES)]))).toBe(CATEGORIES)
    expect(decodeBankFile(new ArrayBuffer(0))).toBe('')
  })
})

describe('several exports at once, each by its own columns and signs', () => {
  const CHEQUING = 'Date;Description;Montant\n2026-01-05;Loyer;-500,00\n2026-01-28;Paie;2 000,00\n'
  const CARD = 'Date;Description;Montant\n2026-01-07;IGA;80,00\n2026-01-26;Remboursement;+15,00\n'
  const amounts = (r: { rows: BankRow[] }) => r.rows.map((x) => [x.description, x.amount])
  const chequing = [['Loyer', -500], ['Paie', 2000]]
  const card = [['IGA', -80], ['Remboursement', 15]]

  it('a signed chequing file and an unsigned card file, in both orders: the card purchases stay money out', () => {
    expect(amounts(readBankFiles([CHEQUING, CARD]))).toEqual([...chequing, ...card])
    expect(amounts(readBankFiles([CARD, CHEQUING]))).toEqual([...card, ...chequing])
    expect(readBankFiles([CHEQUING, CARD]).skipped).toBe(0)
  })

  it('debit and credit columns next to a single amount column, in another order', () => {
    const twoColumns = 'Date,Description,Débit,Crédit\n2026-02-01,Loyer,1200.00,\n2026-02-02,Paie,,3000.00\n'
    const oneColumn = 'Montant,Description,Date\n-35.50,IGA,2026-02-03\n'
    for (const files of [[twoColumns, oneColumn], [oneColumn, twoColumns]]) {
      const r = readBankFiles(files)
      expect(Object.fromEntries(amounts(r))).toEqual({ Loyer: -1200, Paie: 3000, IGA: -35.5 })
      expect(r.skipped).toBe(0)
    }
  })

  it('a semicolon file next to a comma file', () => {
    const comma = 'Date,Description,Amount\n2026-01-09,Shop,-12.50\n'
    expect(amounts(readBankFiles([CHEQUING, comma]))).toEqual([...chequing, ['Shop', -12.5]])
    expect(amounts(readBankFiles([comma, CHEQUING]))).toEqual([['Shop', -12.5], ...chequing])
  })

  it('a day-first file next to a month-first file: each keeps its own order, ambiguous dates included', () => {
    const dayFirst = 'Date,Description,Amount\n07/10/2026,A,-1.00\n13/10/2026,B,-2.00\n25/10/2026,C,-3.00\n'
    const monthFirst = 'Date,Description,Amount\n11/05/2026,D,-4.00\n11/15/2026,E,-5.00\n'
    const r = readBankFiles([dayFirst, monthFirst])
    expect(r.rows.map((x) => [x.month, x.day])).toEqual([[10, 7], [10, 13], [10, 25], [11, 5], [11, 15]])
    expect(r.skipped).toBe(0)
  })

  it('adds up the lines each file skipped', () => {
    expect(readBankFiles([CHEQUING + 'Total;;1 500,00\n', CARD + 'Total;;65,00\n', 'bonjour']).skipped).toBe(3)
  })

  it('one file reads as it does alone, and no file reads nothing', () => {
    for (const text of [CHEQUING, CARD, 'bonjour\nle monde', '']) expect(readBankFiles([text])).toEqual(readBank(text))
    expect(readBankFiles([])).toEqual({ rows: [], skipped: 0 })
  })

  it('the same header repeated in ONE pasted text starts a new account: its own signs, and not a skipped line', () => {
    const both = readBank(CHEQUING + CARD)
    expect(amounts(both)).toEqual([...chequing, ...card])
    expect(both.skipped).toBe(0)
    expect(amounts(readBank(CARD + CHEQUING))).toEqual([...card, ...chequing])
  })

  it('another header further down a pasted text brings its own columns and its own date order', () => {
    const r = readBank('Date,Description,Amount\n13/10/2026,A,-1.00\n07/10/2026,B,-2.00\nDescription,Withdrawal,Deposit,Date\nC,3.00,,11/05/2026\nD,,4.00,11/15/2026\n')
    expect(r.rows.map((x) => [x.description, x.month, x.day, x.amount])).toEqual([['A', 10, 13, -1], ['B', 10, 7, -2], ['C', 11, 5, -3], ['D', 11, 15, 4]])
    expect(r.skipped).toBe(0)
  })

  it('a transaction whose words look like column names is still a transaction', () => {
    const r = readBank("Date;Description;Catégorie;Montant\n2026-01-01;Jour de l'an;Valeur mobilière;-20,00\n2026-01-02;Paie;Revenus;100,00\n")
    expect(r.rows.map((x) => x.amount)).toEqual([-20, 100])
    expect(r.skipped).toBe(0)
  })
})

describe('one file, one reading', () => {
  it('a month-first export is read month first on EVERY row, ambiguous ones included — « 10/07 » with « 10/15 » is October 7, not July 10', () => {
    const csv = 'Date,Description,Amount\n10/07/2026,Café,-4.50\n10/15/2026,Épicerie,-82.10\n10/03/2026,Paie,1500.00'
    const rows = readBank(csv).rows
    expect(rows.map((r) => [r.month, r.day])).toEqual([[10, 7], [10, 15], [10, 3]])
    expect(dateOrderOf(['10/07/2026', '10/15/2026'])).toBe('mdy')
  })

  it('a day-first file (any first figure over 12) and a file that never says are read day first', () => {
    expect(dateOrderOf(['07/10/2026', '13/10/2026'])).toBe('dmy')
    expect(dateOrderOf(['07/10/2026', '08/10/2026'])).toBe('dmy')
    expect(readBank('Date,Description,Montant\n07/10/2026,Café,-4,50\n13/10/2026,Épicerie,-82,10').rows.map((r) => [r.month, r.day])).toEqual([[10, 7], [10, 13]])
  })

  it('money out written « -$45.00 » or « 45,00- » is a minus sign: an unsigned amount in the same file is money IN', () => {
    for (const out of ['-$45.00', '$-45.00', '45.00-']) {
      const rows = readBank(`Date,Description,Amount\n2026-10-01,Épicerie,${out}\n2026-10-02,Remboursement,20.00`).rows
      expect(rows.map((r) => r.amount), out).toEqual([-45, 20])
    }
  })

  it('only the AMOUNT column says the sign: a description that looks like one (« (Réf. 4521) », « Retour 12- ») leaves unsigned amounts as money out', () => {
    const rows = readBank('Date,Description,Amount\n2026-10-01,(Réf. 4521),4.50\n2026-10-02,Retour 12-,82.10\n2026-10-03,Café - Montréal,3.25').rows
    expect(rows.map((r) => r.amount)).toEqual([-4.5, -82.1, -3.25])
  })
})
