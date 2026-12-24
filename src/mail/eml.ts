/** Liest eine E-Mail und gibt mögliche Rechnungsanhänge (PDF, XML) zurück. */
export async function parseEml(raw: Uint8Array): Promise<{ from?: string; subject?: string; messageId?: string; files: { name: string; bytes: Uint8Array }[] }> {
  const { simpleParser } = await import('mailparser')
  const m = await simpleParser(Buffer.from(raw), { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true })
  const files = m.attachments
    .filter((a) => /\.(pdf|xml)$/i.test(a.filename ?? '') || ['application/pdf', 'application/xml', 'text/xml'].includes(a.contentType))
    .map((a, i) => ({ name: a.filename ?? `anhang-${i + 1}.${a.contentType.includes('pdf') ? 'pdf' : 'xml'}`, bytes: new Uint8Array(a.content) }))
  return { from: m.from?.value[0]?.address, subject: m.subject, messageId: m.messageId, files }
}
