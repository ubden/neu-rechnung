import { toSemantic as real } from '../../einvoice/model.ts'

export * from '../../einvoice/model.ts'
/** Auch die reine XML-Rechnung sagt, dass sie aus der Demo stammt. */
export const toSemantic: typeof real = (...a) => { const s = real(...a); s.notes.push({ code: 'AAI', text: 'DEMO: Musterrechnung aus der Neu-Rechnung-Demo, keine echte Rechnung.' }); return s }
