import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { damaged } from './damage.ts'
import { newValidator } from './helpers.ts'

// tests/fixtures/rule-messages.json hält fest, was ein zweiter XSLT-Prozessor (Saxon) zu denselben Rechnungen meldet: Regeln, Stufe, Fundstelle und Text.
test('die amtlichen Regeln melden bei beschädigten Rechnungen dasselbe wie Saxon', () => {
  const v = newValidator(), want = JSON.parse(readFileSync('tests/fixtures/rule-messages.json', 'utf8')) as Record<string, string | [string, string]>, got: typeof want = {}
  for (const c of damaged()) for (const k of ['EN16931', 'XRechnung']) {
    const at = `${c.name} ${k}`
    let svrl: string
    // Werte wie „abc“ in einem Betrag brechen die Regeln ab. Im Programm hält sie vorher das Schema auf.
    try { svrl = v.svrl(`${k}-${c.syntax}-validation`, c.xml) } catch { got[at] = 'Abbruch'; continue }
    const l = [...svrl.matchAll(/<svrl:failed-assert\b([^>]*)>([\s\S]*?)<\/svrl:failed-assert>/g)].map(([, a, b]) => [...['id', 'flag', 'location'].map((q) => a.match(new RegExp(`\\b${q}="([^"]*)"`))?.[1] ?? ''), (b.match(/<svrl:text[^>]*>([\s\S]*?)<\/svrl:text>/)?.[1] ?? '').replace(/\s+/g, ' ').trim()].join('|'))
    if (l.length) got[at] = [l.map((x) => x.split('|')[0]).join(' '), createHash('sha256').update(l.join('\n')).digest('hex').slice(0, 16)]
  }
  expect(Object.keys(want).length).toBeGreaterThan(300); expect(got).toEqual(want)
}, 120_000)
