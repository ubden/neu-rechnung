/** Dateinamen nach eigenem Muster. {NUMMER} ist Pflicht, damit zwei Belege nie denselben Namen bekommen. */
export const NAME_PARTS = ['BELEGART', 'NUMMER', 'DATUM', 'JAHR', 'MONAT', 'KUNDE', 'KUNDENNUMMER'] as const
export type NameValues = Record<(typeof NAME_PARTS)[number], string>
export const validNamePattern = (f: string): boolean => f.length <= 120 && f.includes('{NUMMER}') && !/[<>:"/\\|?*\u0000-\u001f]/.test(f) && (f.match(/\{[^}]*\}?/g) ?? []).every((p) => (NAME_PARTS as readonly string[]).includes(p.slice(1, -1)) && p.endsWith('}'))
/** Fehlt eine Angabe (z. B. die Kundennummer), verschwindet auch das doppelte Trennzeichen. */
export const fillName = (f: string, v: NameValues): string => f.replace(/\{([A-Z]+)\}/g, (m, k: string) => (k in v ? v[k as keyof NameValues].slice(0, 60) : m)).replace(/([_\- ])[_\- ]*\1/g, '$1').replace(/^[_\- ]+|[_\- ]+$/g, '')
