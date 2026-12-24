const PREFERRED = ['factur-x.xml', 'xrechnung.xml', 'zugferd-invoice.xml']
export const isPdf = (b: Uint8Array): boolean => new TextDecoder('latin1').decode(b.subarray(0, 1024)).includes('%PDF-')

/** Liest das eingebettete Rechnungs-XML aus einem hybriden PDF. */
export async function extractXml(pdf: Uint8Array): Promise<{ name: string; data: Uint8Array } | null> {
  const { PDFDocument } = await import('@cantoo/pdf-lib')
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false })
  const files = doc.getAttachments().filter((a) => a.name?.toLowerCase().endsWith('.xml'))
  const hit = PREFERRED.map((n) => files.find((f) => f.name.toLowerCase() === n)).find(Boolean)
    ?? files.find((f) => /CrossIndustry(Invoice|Document)|:Invoice-2|:CreditNote-2/.test(new TextDecoder().decode(f.data.subarray(0, 4000))))
  return hit ? { name: hit.name, data: hit.data } : null
}
