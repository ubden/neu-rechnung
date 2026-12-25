/** Spalten, die die Verbindungsdatei herausgibt, aus ihrem eigenen Text gelesen. So kann der Nachbau nicht mehr verraten als das Original. */
import { connectorFile } from '../src/shops/connectorfile.ts'

const php = connectorFile('0'.repeat(64)), words = (s: string) => [...s.matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1])
const orders = words(/\$want = array\(([^;]*)\);/.exec(php)![1]), who = words(/foreach \(array\(('customers_'[^)]*)\)/.exec(php)![1]), what = words(/foreach \(array\(('name'[^)]*)\)/.exec(php)![1])
const part = (name: string) => words(new RegExp(`'${name}' => array\\('[a-z_]+', array\\(([^)]*)\\)`).exec(php)![1])
export const FILES = { orders: [...orders, ...who.flatMap((w) => what.map((x) => w + x))], products: part('products'), attributes: part('attributes'), totals: part('totals'), history: part('history'), stats: part('stats') }
