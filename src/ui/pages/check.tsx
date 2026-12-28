import { useState } from 'react'
import { Inbox, RotateCcw } from 'lucide-react'
import type { ParsedInvoice, ValidationReport } from '../../core/types.ts'
import type { AppState } from '../../service/types.ts'
import { api } from '../api.ts'
import { Button, Drop, Page, useBusy } from '../ui.tsx'
import { useT } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { InvoiceView, useImportToast } from './inbox.tsx'
import { Report } from './report.tsx'

export function CheckPage({ go }: { state: AppState; go: Go }) {
  const { t } = useT(), show = useImportToast(), { busy, run } = useBusy(), [r, set] = useState<{ report: ValidationReport; parsed: ParsedInvoice | null; name: string; bytes: Uint8Array }>()
  const check = (f: { name: string; bytes: Uint8Array }[]) => void run(async () => { set({ ...(await api.validate(f[0].name, f[0].bytes)), ...f[0] }) })
  return <Page title={t('chk_t')} sub={t('chk_b')} actions={r && <><Button icon={RotateCcw} onClick={() => set(undefined)}>{t('chk_again')}</Button>{(r.parsed || r.report.verdict === 'not_einvoice') && <Button call="incomingImport" icon={Inbox} busy={busy} onClick={() => void run(async () => { const x = await api.incomingImport([{ name: r.name, bytes: r.bytes }]); show(x); if (x[0]?.id) go({ page: 'inbox', id: x[0].id }) })}>{t('chk_import')}</Button>}</>}>
    {!r ? <>{busy ? <p className="muted">{t('fin_busy')}</p> : <Drop onFiles={check} />}</> : <><h2>{r.name}</h2><Report r={r.report} />{r.parsed && <InvoiceView p={r.parsed} />}</>}
  </Page>
}
