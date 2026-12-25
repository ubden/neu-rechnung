/** Die Verbindungsdatei auf einem echten Webserver mit PHP und einer echten Datenbank. Läuft nur dort, wo NR_PHP_DIR gesetzt ist, siehe .github/workflows/test.yml. */
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { AppError } from '../src/core/errors.ts'
import type { App } from '../src/service/app.ts'
import { shopConnect, shopLinkFile, shopRows, shopState, shopSync, shopView } from '../src/service/shops.ts'
import type { ShopId } from '../src/shops/order.ts'
import { at, modifiedShop, oscShop, xtShop, type Shop } from './classic-data.ts'
import { fakeConnector } from './fake-connector.ts'
import { newApp } from './service-helpers.ts'

const dir = process.env.NR_PHP_DIR, url = process.env.NR_PHP_URL ?? 'http://127.0.0.1:8099', host = process.env.NR_DB_HOST ?? '127.0.0.1:3306', user = 'root', pass = process.env.NR_DB_PASS ?? 'test'
const q = (s: string | null) => (s === null ? 'NULL' : `'${s.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`), php = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
const type = (c: string) => (/^(date_|last_modified)/.test(c) ? 'DATETIME NULL' : /(?<!vat)_id$|^sort_order$|^orders_status$|^allow_tax$|^products_count$/.test(c) ? 'INT NULL' : /price|_tax$|quantity|^value$|currency_value|discount/.test(c) ? 'DECIMAL(15,4) NULL' : 'VARCHAR(255) NULL')
/** Legt nur an, was gebraucht wird. Alte Shops speichern in latin1, neuere in UTF-8. */
const schema = (s: Shop, charset: string) => Object.entries(s.tables).flatMap(([name, t]) => [`CREATE TABLE \`${s.prefix}${name}\` (${t.cols.map((c) => `\`${c}\` ${type(c)}`).join(', ')}) DEFAULT CHARSET=${charset}`, ...t.rows.map((r) => `INSERT INTO \`${s.prefix}${name}\` VALUES (${r.map(q).join(', ')})`)])
  .concat(Object.keys(s.config).length ? [`CREATE TABLE \`${s.prefix}configuration\` (configuration_key VARCHAR(255), configuration_value VARCHAR(255)) DEFAULT CHARSET=${charset}`, ...Object.entries(s.config).map(([k, v]) => `INSERT INTO \`${s.prefix}configuration\` VALUES (${q(k)}, ${q(v)})`)] : [])
const LOAD = `<?php
mysqli_report(MYSQLI_REPORT_OFF);
list($h, $port) = explode(':', ${php(host)});
$db = mysqli_connect($h, ${php(user)}, ${php(pass)}, '', (int) $port);
if (!$db) { die('connect: ' . mysqli_connect_error()); }
mysqli_set_charset($db, $_POST['names']);
mysqli_query($db, "SET SESSION sql_mode=''");
foreach (json_decode($_POST['sql'], true) as $sql) { if (!mysqli_query($db, $sql)) { die($sql . ': ' . mysqli_error($db)); } }
if (isset($_POST['sum'])) { $out = array(); foreach (json_decode($_POST['sum'], true) as $t) { $r = mysqli_fetch_assoc(mysqli_query($db, 'CHECKSUM TABLE ' . $t)); $out[] = $r['Checksum']; } die(json_encode($out)); }
die('ok ' . PHP_VERSION . ' ' . mysqli_get_server_info($db));
`
const load = async (sql: string[], names = 'utf8', sum?: string[]) => (await fetch(`${url}/load.php`, { method: 'POST', body: new URLSearchParams({ sql: JSON.stringify(sql), names, ...(sum ? { sum: JSON.stringify(sum) } : {}) }) })).text()
const CONFIG: Record<string, [file: string, text: string]> = {
  osc: ['includes/configure.php', `<?php\n  define('HTTP_SERVER', 'http://shop.test');\n  define('DB_SERVER', ${php(host)});\n  define('DB_SERVER_USERNAME', ${php(user)});\n  define('DB_SERVER_PASSWORD', ${php(pass)});\n  define('DB_DATABASE', 'nr_test');\n?>\n`],
  xt: ['conf/config.php', `<?php\ndefined('_VALID_CALL') or die('Direct Access is not allowed.');\ndefine('_SYSTEM_DATABASE_HOST', ${php(host)});\ndefine('_SYSTEM_DATABASE_USER', ${php(user)});\ndefine('_SYSTEM_DATABASE_PWD', ${php(pass)});\ndefine('_SYSTEM_DATABASE_DATABASE', 'nr_test');\ndefine('DB_PREFIX', 'xt');\n`],
  global: ['includes/OSC/Conf/global.php', `<?php\n$ini = <<<EOD\ndb_server = "${host}"\ndb_server_username = "${user}"\ndb_server_password = "${pass}"\ndb_database = "nr_test"\ndb_table_prefix = "osc_"\nEOD;\n`],
}
/** Leerer Webspace mit Konfiguration und Datenbank eines Shops */
async function install(s: Shop, config: keyof typeof CONFIG, charset = 'utf8', names = 'utf8') {
  for (const f of readdirSync(dir!)) rmSync(join(dir!, f), { recursive: true, force: true })
  const [file, text] = CONFIG[config]
  mkdirSync(join(dir!, file, '..'), { recursive: true }); writeFileSync(join(dir!, file), text); writeFileSync(join(dir!, 'load.php'), LOAD); writeFileSync(join(dir!, 'index.php'), '<?php echo "<!DOCTYPE html><html>Shop</html>";')
  expect(await load(['DROP DATABASE IF EXISTS nr_test', `CREATE DATABASE nr_test DEFAULT CHARACTER SET ${charset}`, 'USE nr_test', ...schema(s, charset)], names)).toMatch(/^ok /)
}
const view = (app: App) => [...shopRows(app, 'todo'), ...shopRows(app, 'done')].map((r) => { const { id, ...rest } = r; return [rest, ['ready', 'wait', 'check'].includes(r.state) && r.why !== 'cash' && r.why !== 'currency' ? shopView(app, id).lines : null] })
const start = () => { const app = newApp({}); app.savePrefs({ modules: ['shops', 'stock', 'bank', 'expenses'] }); return app }, code = (p: Promise<unknown>) => p.then(() => 'ok', (e: AppError) => e.code)

describe.skipIf(!dir)('Verbindungsdatei auf echtem PHP', () => {
  const stops: (() => Promise<void>)[] = []
  beforeAll(() => { expect(existsSync(dir!)).toBe(true) })
  afterAll(async () => { for (const s of stops) await s() })
  /** Derselbe Shop einmal echt und einmal nachgebaut: Beide müssen dieselben Bestellungen ergeben. */
  const both = async (shop: ShopId, data: Shop) => {
    const real = start(), f = await shopLinkFile(real, shop); writeFileSync(join(dir!, f.name), f.bytes)
    const like = start(), fake = await fakeConnector(data), g = await shopLinkFile(like, shop); stops.push(fake.stop); fake.file = { name: g.name, text: new TextDecoder().decode(g.bytes) }
    const link = (app: App, address: string) => shopConnect(app, { shop, address, id: '', secret: '', start: 'days60' })
    expect((await link(real, url)).links[0].statuses).toEqual((await link(like, fake.url)).links[0].statuses)
    const a = await shopSync(real), b = await shopSync(like); expect(a.errors).toEqual([]); expect(a).toEqual(b); expect(view(real)).toEqual(view(like)); expect(shopState(real).links[0].pays).toEqual(shopState(like).links[0].pays)
    return { real, like, fake, file: f.name }
  }
  test('osCommerce, Tabellen in latin1 mit UTF-8 darin', async () => {
    // So sehen viele alte Datenbanken aus: Der Shop schrieb UTF-8 über eine latin1-Verbindung.
    const s = oscShop(); await install(s, 'osc', 'latin1', 'latin1'); const { real, file } = await both('oscommerce', s)
    expect(JSON.stringify(real.db.all('SELECT data FROM shop_orders'))).toContain('Größe')
    const raw = await (await fetch(`${url}/${file}`, { method: 'POST', body: new URLSearchParams({ key: (JSON.parse(await real.opt.secrets.decrypt(real.setting<string>('shop_oscommerce_key')!)) as { key: string }).key, do: 'orders', from: at(60), since: at(60), after: '0', size: '200' }) })).text()
    expect(JSON.parse(raw).orders).toHaveLength(4); expect(raw).not.toContain('4111'); expect(raw).not.toContain('cc_number')
  })
  test('modified, mehrere Seiten, und die Datenbank bleibt unverändert', async () => {
    const s = modifiedShop(), first = s.tables.orders.rows[0], line = s.tables.orders_products.rows[0], sum = s.tables.orders_total.rows.filter((r) => r[1] === '201')
    for (let i = 0; i < 120; i++) { const id = String(1000 + i); s.tables.orders.rows.push([id, ...first.slice(1)]); s.tables.orders_products.rows.push([`9${id}`, id, ...line.slice(2)]); s.tables.orders_total.rows.push(...sum.map((r, k) => [`9${id}${k}`, id, ...r.slice(2)])) }
    await install(s, 'osc'); const tables = Object.keys(s.tables).map((t) => `nr_test.${t}`), before = await load(['USE nr_test'], 'utf8', tables)
    expect(JSON.parse(before)).toHaveLength(tables.length); const { real } = await both('modified', s); expect(real.db.get<{ n: number }>('SELECT count(*) n FROM shop_orders')!.n).toBe(127); expect(await load(['USE nr_test'], 'utf8', tables)).toBe(before)
  })
  test('xt:Commerce mit eigener Konfiguration, zweiter Shop in derselben Datenbank, Status ohne Änderungsdatum', async () => {
    const s = xtShop(); await install(s, 'xt', 'utf8mb4', 'utf8mb4'); await load(['USE nr_test', ...schema({ ...modifiedShop(), config: {} }, 'utf8mb4')], 'utf8mb4')
    const { real, like, fake } = await both('xtcommerce', s), row = ['9', '303', '33', at(0, '00:00:01')], since = (a: App) => a.setting<{ since: string }>('shop_xtcommerce')!.since
    expect(await load(['USE nr_test', `INSERT INTO xt_orders_status_history VALUES (${row.map(q).join(', ')})`])).toMatch(/^ok /); fake.shop.tables.orders_status_history.rows.push(row)
    await shopSync(real); await shopSync(like); expect([since(real), since(like)]).toEqual([row[3], row[3]]); expect(view(real)).toEqual(view(like))
  })
  test('osCommerce 2.4 mit Vorsatz vor den Tabellen', async () => { const s = { ...oscShop(), prefix: 'osc_' }; await install(s, 'global'); await both('oscommerce', s) })
  test('ohne Schlüssel, am falschen Ort und ohne Datenbank', async () => {
    const s = modifiedShop(); await install(s, 'osc'); const app = start(), f = await shopLinkFile(app, 'modified'), put = (path: string) => { mkdirSync(join(dir!, path), { recursive: true }); writeFileSync(join(dir!, path, f.name), f.bytes) }, link = (address = url) => code(shopConnect(app, { shop: 'modified', address, id: '', secret: '', start: 'days60' }))
    expect(await link()).toBe('shop_file_missing'); put('leer'); expect(await link(`${url}/leer`)).toBe('shop_file_place'); put('.')
    for (const r of [await fetch(`${url}/${f.name}`), await fetch(`${url}/${f.name}?key=x&do=orders`), await fetch(`${url}/${f.name}`, { method: 'POST', body: new URLSearchParams({ key: 'x', do: 'hello' }) }), await fetch(`${url}/${f.name}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'key[]=x&do=hello' })]) { expect(r.status).toBe(403); expect(await r.text()).toBe('{"error":"key"}') }
    await load(['DROP TABLE nr_test.orders_total']); expect(await link()).toBe('shop_file_place'); await load(['DROP DATABASE nr_test']); expect(await link()).toBe('shop_file_db')
  })
})
