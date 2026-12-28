/** Kopiert auch dort, wo der Browser die Zwischenablage nur über https freigibt, etwa bei einem Server im eigenen Netz. */
export async function copyText(s: string): Promise<void> {
  try { await navigator.clipboard.writeText(s) } catch {
    const at = document.activeElement as HTMLElement | null, a = document.createElement('textarea')
    a.value = s; a.style.cssText = 'position:fixed;opacity:0'; (document.querySelector('dialog[open]') ?? document.body).append(a); a.select(); document.execCommand('copy'); a.remove(); at?.focus()
  }
}
