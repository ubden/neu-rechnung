/** Was nur das installierte Programm kann: E-Mail, Geräte, Netzwerk, Cloud. Die Demo ruft es nie auf, scripts und Oberfläche melden vorher `demo_only`. */
import { AppError } from '../../core/errors.ts'

const none = (): never => { throw new AppError('demo_only') }
export default none
// node:net, node:child_process, node:stream
export const connect = none, spawn = none, pipeline = none
export class Readable { static fromWeb = none; static from = none }
// node:os
export const type = (): string => 'Browser-Demo', release = (): string => '', version = type, arch = (): string => 'WebAssembly', homedir = (): string => '/', networkInterfaces = () => ({})
// nodemailer, imapflow, mailparser
export const createTransport = none, simpleParser = none, ImapFlow = none
