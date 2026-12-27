/** Die Bibliothek liefert keine Typen mit. Hier steht nur, was der Prüfer nutzt. */
declare module '@tradik/xslt3' {
  interface Result { principal: unknown; output: unknown }
  export function compileStylesheet(xsl: string, o: { parseXml: (xml: string) => unknown }): { transform(o: { source: unknown }): Result }
  export function serialize(items: unknown[], output: unknown): string
}
