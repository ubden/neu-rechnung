/** SaxonJS liegt unverändert neben der Demo. Der Prüf-Thread lädt es, bevor er den Prüfer lädt. */
export const createRequire = () => (): unknown => (globalThis as unknown as { saxon: unknown }).saxon
