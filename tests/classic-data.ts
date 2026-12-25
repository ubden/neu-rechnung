/** Bestellungen, wie sie in den Datenbanken von osCommerce, modified und xt:Commerce stehen. Dieselben Zeilen dienen dem Nachbau und der echten Datenbank. */
import { addDays, localToday } from '../src/core/calc.ts'

export type Cell = string | null
export type Table = { cols: string[]; rows: Cell[][] }
export interface Shop { prefix: string; kind: 'osc' | 'xtc' | 'xt'; config: Record<string, string>; tables: Record<string, Table> }
export const at = (n: number, time = '10:00:00') => `${addDays(localToday(), -n)} ${time}`

const table = (cols: string, ...rows: Cell[][]): Table => ({ cols: cols.split(' '), rows })
const osc = (id: number, days: number, status: string, pay: string, x: { land?: string; company?: string; changed?: string | null; currency?: string } = {}): Cell[] => { const who = ['Mia Beispiel', x.company ?? '', 'Musterweg 3', '', 'Bochum', '44787', '', x.land ?? 'Germany']; return [String(id), '7', ...who, 'mia@test.example', ...who, ...who, pay, x.changed === undefined ? at(days - 1) : x.changed, at(days), status, x.currency ?? 'EUR', '1.000000', '4111111111111111'] }
const oscWho = (w: string) => ['name', 'company', 'street_address', 'suburb', 'city', 'postcode', 'state', 'country'].map((c) => `${w}_${c}`).join(' ')
export const oscShop = (): Shop => ({
  prefix: '', kind: 'osc', config: { DEFAULT_CURRENCY: 'EUR', DISPLAY_PRICE_WITH_TAX: 'true', DEFAULT_LANGUAGE: 'de' },
  tables: {
    languages: table('languages_id name code', ['1', 'English', 'en'], ['2', 'Deutsch', 'de']),
    countries: table('countries_id countries_name countries_iso_code_2', ['81', 'Germany', 'DE'], ['14', 'Austria', 'AT'], ['223', 'United States', 'US']),
    orders_status: table('orders_status_id language_id orders_status_name', ['1', '1', 'Pending'], ['1', '2', 'Offen'], ['2', '1', 'Processing'], ['2', '2', 'In Bearbeitung'], ['3', '1', 'Delivered'], ['3', '2', 'Versendet'], ['4', '1', 'Cancelled'], ['4', '2', 'Storniert']),
    orders: table(`orders_id customers_id ${oscWho('customers')} customers_email_address ${oscWho('delivery')} ${oscWho('billing')} payment_method last_modified date_purchased orders_status currency currency_value cc_number`,
      osc(101, 9, '3', 'Nachnahme'), osc(102, 8, '1', 'Vorkasse', { changed: null }), osc(103, 7, '4', 'PayPal'), osc(104, 6, '3', 'PayPal', { land: 'United States' })),
    orders_products: table('orders_products_id orders_id products_id products_model products_name products_price final_price products_tax products_quantity',
      ['1', '101', '5', 'TB-1', 'Tasse Blau', '10.0840', '10.0840', '19.0000', '2'], ['2', '102', '6', 'B-7', 'Backbuch', '18.6916', '18.6916', '7.0000', '1'], ['3', '102', '5', 'TB-1', 'Tasse', '8.0000', '10.0840', '19.0000', '1'], ['4', '103', '5', 'TB-1', 'Tasse Blau', '10.0840', '10.0840', '19.0000', '1'], ['5', '104', '5', 'TB-1', 'Tasse Blau', '10.0840', '10.0840', '0.0000', '1']),
    orders_products_attributes: table('orders_products_attributes_id orders_id orders_products_id products_options products_options_values', ['1', '102', '3', 'Farbe', 'Rot'], ['2', '102', '3', 'Größe', 'L']),
    orders_total: table('orders_total_id orders_id title text value class sort_order',
      ['1', '101', 'Zwischensumme:', '24,00€', '24.0000', 'ot_subtotal', '1'], ['2', '101', 'Versandkosten (DHL):', '4,90€', '4.9000', 'ot_shipping', '2'], ['3', '101', 'MwSt. 19%:', '4,61€', '4.6143', 'ot_tax', '3'], ['4', '101', 'Summe:', '<strong>28,90€</strong>', '28.9000', 'ot_total', '4'],
      ['5', '102', 'Versandkosten:', '4,90€', '4.9000', 'ot_shipping', '2'], ['6', '102', 'MwSt. 7%:', '', '1.3084', 'ot_tax', '3'], ['7', '102', 'MwSt. 19%:', '', '2.6983', 'ot_tax', '3'], ['8', '102', 'Summe:', '', '36.9000', 'ot_total', '4'],
      ['9', '103', 'Summe:', '', '12.0000', 'ot_total', '4'], ['10', '104', 'Versand:', '', '15.0000', 'ot_shipping', '2'], ['11', '104', 'Summe:', '', '25.0800', 'ot_total', '4']),
    orders_status_history: table('orders_status_history_id orders_id orders_status_id date_added', ['1', '101', '1', at(9)], ['2', '101', '3', at(8)], ['3', '102', '1', at(8)], ['4', '103', '4', at(6)], ['5', '104', '1', at(6)]),
  },
})

const xtc = (id: number, days: number, status: string, pay: [string, string], x: { company?: string; vat?: string; land?: string } = {}): Cell[] => { const who = ['Jonas Müller', 'Jonas', 'Müller', x.company ?? '', 'Am Markt 1', '2. OG', 'Köln', '50667', 'Deutschland', x.land ?? 'DE']; return [String(id), x.vat ?? '', ...who, 'jonas@test.example', ...who, ...who, pay[1], pay[0], at(days - 2), at(days), status, 'EUR', '1.000000'] }
const xtcWho = (w: string) => ['name', 'firstname', 'lastname', 'company', 'street_address', 'suburb', 'city', 'postcode', 'country', 'country_iso_code_2'].map((c) => `${w}_${c}`).join(' ')
const xtcLine = (id: number, order: number, name: string, final: string, tax: string, qty: string, allow = '1', ean = ''): Cell[] => [String(id), String(order), `ART-${id}`, ean, name, final, final, tax, qty, allow]
let total = 0
const sums = (order: number, ...l: [cls: string, title: string, value: string, text?: string][]): Cell[][] => l.map(([cls, title, value, text], i) => [String(++total), String(order), title, text ?? `${value} EUR`, value, cls, String(i)])
const PAYPAL: [string, string] = ['paypalplus', 'PayPal'], BILL: [string, string] = ['invoice', 'Rechnung'], BEFORE: [string, string] = ['moneyorder', 'Vorkasse']
export const modifiedShop = (): Shop => ({
  prefix: '', kind: 'xtc', config: { DEFAULT_CURRENCY: 'EUR' },
  tables: {
    languages: table('languages_id name code', ['1', 'English', 'en'], ['2', 'Deutsch', 'de']),
    countries: table('countries_id countries_name countries_iso_code_2', ['81', 'Germany', 'DE']),
    orders_status: table('orders_status_id language_id orders_status_name', ['1', '2', 'Offen'], ['2', '2', 'In Bearbeitung'], ['3', '2', 'Versendet'], ['4', '2', 'Storniert'], ['5', '2', 'Zahlung eingegangen'], ['6', '2', 'PayPal: nicht abgeschlossen']),
    orders: table(`orders_id customers_vat_id ${xtcWho('customers')} customers_email_address ${xtcWho('delivery')} ${xtcWho('billing')} payment_method payment_class last_modified date_purchased orders_status currency currency_value`,
      xtc(201, 20, '3', PAYPAL), xtc(202, 19, '3', BILL, { company: 'Bau Beispiel GmbH', vat: 'DE123456788' }), xtc(203, 18, '3', BEFORE, { company: 'Holz Muster GmbH', vat: 'ATU12345675', land: 'AT' }), xtc(204, 17, '3', PAYPAL), xtc(205, 16, '5', BEFORE), xtc(206, 15, '3', ['cash', 'Barzahlung bei Abholung']), xtc(207, 14, '3', PAYPAL), xtc(208, 13, '6', PAYPAL)),
    orders_products: table('orders_products_id orders_id products_model products_ean products_name products_price final_price products_tax products_quantity allow_tax',
      xtcLine(1, 201, 'Lampe &quot;Nord&quot;', '59.9700', '19.0000', '3', '1', '4006381333931'), xtcLine(2, 202, 'Schalter', '500.0000', '19.0000', '10', '0'), xtcLine(3, 203, 'Brett', '110.0000', '0.0000', '1', '0'), xtcLine(4, 204, 'Kabel', '50.0000', '19.0000', '1'), xtcLine(5, 205, 'Vase', '40.0000', '19.0000', '1'), xtcLine(6, 206, 'Vase', '40.0000', '19.0000', '1'), xtcLine(7, 207, 'Backbuch', '40.0000', '7.0000', '1'), xtcLine(8, 207, 'Schürze', '60.0000', '19.0000', '1'), xtcLine(9, 208, 'Vase', '40.0000', '19.0000', '1')),
    orders_products_attributes: table('orders_products_attributes_id orders_id orders_products_id products_options products_options_values'),
    orders_total: table('orders_total_id orders_id title text value class sort_order',
      ...sums(201, ['ot_subtotal', 'Zwischensumme:', '59.9700'], ['ot_coupon', 'Kupon HERBST:', '5.0000', '-5,00 EUR'], ['ot_shipping', 'Versandkosten:', '5.9000'], ['ot_tax', 'inkl. MwSt. 19%:', '9.7187'], ['ot_total', '<b>Summe</b>:', '60.8700']),
      ...sums(202, ['ot_subtotal_no_tax', 'Zwischensumme:', '500.0000'], ['ot_shipping', 'Spedition:', '10.0000'], ['ot_tax', 'zzgl. MwSt. 19%:', '96.9000'], ['ot_total', 'Summe:', '606.9000']),
      ...sums(203, ['ot_shipping', 'Versandkosten:', '10.0000'], ['ot_total', 'Summe:', '120.0000']), ...sums(204, ['ot_tax', 'inkl. MwSt. 19%:', '3.2700'], ['ot_total', 'Summe:', '50.0000']),
      ...sums(205, ['ot_gv', 'Gutschein:', '15.0000', '-15,00 EUR'], ['ot_tax', 'inkl. MwSt. 19%:', '6.3866'], ['ot_total', 'Summe:', '25.0000']), ...sums(206, ['ot_total', 'Summe:', '40.0000']),
      // Der Versand ist hier nach dem Wert der Artikel aufgeteilt: 4,00 € zu 7 % und 6,00 € zu 19 %.
      ...sums(207, ['ot_shipping', 'Versandkosten:', '10.0000'], ['ot_tax', 'inkl. MwSt. 7%:', '2.8785'], ['ot_tax', 'inkl. MwSt. 19%:', '10.5378'], ['ot_total', 'Summe:', '110.0000']), ...sums(208, ['ot_total', 'Summe:', '40.0000'])),
    orders_status_history: table('orders_status_history_id orders_id orders_status_id date_added', ['1', '201', '1', at(20)], ['2', '201', '3', at(18)], ['3', '202', '3', at(17)], ['4', '203', '3', at(16)], ['5', '204', '3', at(15)], ['6', '205', '3', at(15)], ['7', '205', '5', at(14)], ['8', '206', '3', at(13)], ['9', '207', '3', at(12)]),
  },
})

const xt = (id: number, days: number, status: string, pay: string, x: { company?: string; vat?: string; land?: string } = {}): Cell[] => { const who = ['Aylin', 'Probe', x.company ?? '', 'Hafenstr. 9', '', 'Hamburg', '20457', 'Deutschland', x.land ?? 'DE']; return [String(id), x.vat ?? null, 'aylin@test.example', ...who, ...who, pay, null, 'EUR', '1.0000', at(days - 1), at(days), status] }
const xtWho = (w: string) => ['firstname', 'lastname', 'company', 'street_address', 'suburb', 'city', 'postcode', 'country', 'country_code'].map((c) => `${w}_${c}`).join(' ')
export const xtShop = (): Shop => ({
  prefix: 'xt_', kind: 'xt', config: {},
  tables: {
    system_status: table('status_id status_class', ['16', 'order_status'], ['33', 'order_status'], ['34', 'order_status'], ['2', 'shipping_status']),
    system_status_description: table('status_id language_code status_name', ['16', 'en', 'Open'], ['16', 'de', 'Offen'], ['33', 'de', 'Versandt'], ['34', 'de', 'Abgebrochen'], ['2', 'de', '3 bis 4 Tage']),
    orders: table(`orders_id customers_vat_id customers_email_address ${xtWho('delivery')} ${xtWho('billing')} payment_code subpayment_code currency_code currency_value last_modified date_purchased orders_status`,
      xt(301, 12, '33', 'xt_paypal'), xt(302, 11, '33', 'xt_invoice', { company: 'Laden Probe OHG' }), xt(303, 10, '16', 'xt_prepayment')),
    orders_products: table('orders_products_id orders_id products_id products_model products_name products_price products_discount products_tax products_quantity allow_tax',
      ['1', '301', '1', 'K-1', 'Kerze', '16.7983', '0.00', '19.0000', '1.00', '1'], ['2', '302', '1', 'K-1', 'Kerze', '10.0000', '10.00', '19.0000', '4.00', '1'], ['3', '303', '1', 'K-1', 'Kerze', '16.7983', null, '19.0000', '2.00', '1']),
    orders_total: table('orders_total_id orders_id orders_total_key orders_total_name orders_total_price orders_total_tax orders_total_quantity allow_tax', ['1', '301', 'shipping', 'DHL', '4.1176', '19.0000', '1.00', '1'], ['2', '302', 'shipping', 'DHL', '4.1176', '19.0000', '1.00', '1'], ['3', '303', 'shipping', 'DHL', '4.1176', '19.0000', '1.00', '1']),
    orders_stats: table('orders_id orders_stats_price products_count', ['301', '24.8900', '1'], ['302', '47.7400', '4'], ['303', '44.8800', '2']),
    orders_status_history: table('orders_status_history_id orders_id orders_status_id date_added', ['1', '301', '16', at(12)], ['2', '301', '33', at(11)], ['3', '302', '33', at(10)]),
  },
})
