/** Fehler mit stabilem Code. Die Oberfläche übersetzt den Code ins Deutsche oder Türkische. */
export class AppError extends Error {
  code: string
  detail?: unknown
  constructor(code: string, detail?: unknown) { super(typeof detail === 'string' ? `${code}: ${detail}` : code); this.code = code; this.detail = detail }
}
