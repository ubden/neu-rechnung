/** Was die angemeldete Person darf. Hier wird nur ausgeblendet, geprüft wird jeder Aufruf auf dem Server. */
import { createContext, useContext } from 'react'
import type { Api } from '../service/api.ts'
import { granted, type Me } from '../service/rights.ts'

export type Call = keyof Api
export const MeCtx = createContext<Me | undefined>(undefined)
/** Am eigenen Rechner gibt es keine Anmeldung, dort ist alles erlaubt. */
export const mayCall = (me: Me | undefined, call: Call, whole = false): boolean => { if (!me) return true; const how = granted(call, me); return whole ? how === 'all' : how !== null }
/** `whole`: nicht nur für das Eigene */
export const useMay = (): ((call: Call, whole?: boolean) => boolean) => { const me = useContext(MeCtx); return (call, whole) => mayCall(me, call, whole) }
