/** Servereinstellungen verbreiteter Anbieter. Hinweise erscheinen übersetzt in der Oberfläche (hint = Schlüssel). */
export interface MailPreset { id: string; label: string; domains: string[]; smtp: { host: string; port: number; secure: boolean }; imap?: { host: string; port: number; secure: boolean }; hint?: string }
export const MAIL_PRESETS: MailPreset[] = [
  { id: 'gmx', label: 'GMX', domains: ['gmx.de', 'gmx.net', 'gmx.at', 'gmx.ch'], smtp: { host: 'mail.gmx.net', port: 587, secure: false }, imap: { host: 'imap.gmx.net', port: 993, secure: true }, hint: 'hint_enable_imap' },
  { id: 'webde', label: 'WEB.DE', domains: ['web.de'], smtp: { host: 'smtp.web.de', port: 587, secure: false }, imap: { host: 'imap.web.de', port: 993, secure: true }, hint: 'hint_enable_imap' },
  { id: 'gmail', label: 'Gmail / Google Workspace', domains: ['gmail.com', 'googlemail.com'], smtp: { host: 'smtp.gmail.com', port: 465, secure: true }, imap: { host: 'imap.gmail.com', port: 993, secure: true }, hint: 'hint_app_password' },
  { id: 'ionos', label: 'IONOS', domains: [], smtp: { host: 'smtp.ionos.de', port: 465, secure: true }, imap: { host: 'imap.ionos.de', port: 993, secure: true } },
  { id: 'strato', label: 'STRATO', domains: [], smtp: { host: 'smtp.strato.de', port: 465, secure: true }, imap: { host: 'imap.strato.de', port: 993, secure: true } },
  { id: 'telekom', label: 'Telekom / T-Online', domains: ['t-online.de', 'magenta.de'], smtp: { host: 'securesmtp.t-online.de', port: 465, secure: true }, imap: { host: 'secureimap.t-online.de', port: 993, secure: true }, hint: 'hint_telekom' },
  { id: 'm365', label: 'Microsoft 365 / Outlook', domains: ['outlook.com', 'outlook.de', 'hotmail.com', 'live.de'], smtp: { host: 'smtp.office365.com', port: 587, secure: false }, hint: 'hint_m365' },
  { id: 'other', label: '…', domains: [], smtp: { host: '', port: 587, secure: false }, imap: { host: '', port: 993, secure: true } },
]
