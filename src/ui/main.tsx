import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Root } from './app.tsx'
import { ONLINE } from './net.ts'
import { Gate } from './pages/login.tsx'
import './styles.css'

createRoot(document.getElementById('root')!).render(<StrictMode>{ONLINE ? <Gate>{(onMe) => <Root onMe={onMe} />}</Gate> : <Root />}</StrictMode>)
