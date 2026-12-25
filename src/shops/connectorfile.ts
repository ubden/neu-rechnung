/**
 * Verbindungsdatei für Shops auf eigenem Webspace: xt:Commerce, modified und osCommerce.
 * Der Nutzer lädt sie einmal in den Hauptordner seines Shops. Sie liest nur, läuft ab PHP 5.6 und antwortet nur dem, der den Schlüssel kennt.
 * In der Datei steht nicht der Schlüssel, sondern nur sein Fingerabdruck.
 */
export const CONNECTOR_VERSION = 1

const PHP = String.raw`<?php
/*
 * Neu-Rechnung: Verbindung zu diesem Shop.
 *
 * Diese Datei gehört in den Hauptordner des Shops, neben die index.php.
 * Sie liest Bestellungen und Bestellstatus aus der Datenbank. Sie ändert nichts.
 * Sie antwortet nur dem Programm, das sie erzeugt hat. Zum Trennen einfach löschen.
 *
 * https://github.com/ubden/neu-rechnung, Lizenz Apache-2.0
 */
error_reporting(0);
@ini_set('display_errors', '0');
@set_time_limit(60);
ob_start();

function nr_send($code, $data)
{
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    $text = json_encode($data);
    if ($text === false) {
        array_walk_recursive($data, 'nr_utf8');
        $text = json_encode($data);
    }
    echo $text;
    exit;
}

/* Zeichen, die kein gültiges UTF-8 sind, würden sonst die ganze Antwort verhindern. */
function nr_utf8(&$v)
{
    if (is_string($v) && !preg_match('//u', $v)) {
        $v = preg_replace('/[^\x09\x0A\x0D\x20-\x7E]/', '?', $v);
    }
}

function nr_post($name)
{
    return isset($_POST[$name]) && is_string($_POST[$name]) ? $_POST[$name] : '';
}

function nr_same($a, $b)
{
    if (strlen($a) !== strlen($b)) {
        return false;
    }
    $diff = 0;
    for ($i = 0; $i < strlen($a); $i++) {
        $diff |= ord($a[$i]) ^ ord($b[$i]);
    }
    return $diff === 0;
}

/* Zugang zur Datenbank aus der Konfiguration des Shops, dazu der Vorsatz der Tabellen, falls er dort steht */
function nr_config()
{
    $dir = dirname(__FILE__);
    if (!defined('_VALID_CALL')) {
        define('_VALID_CALL', 'true');
    }
    if (!defined('_VALID_XTC')) {
        define('_VALID_XTC', true);
    }
    if (!defined('_SRV_WEBROOT')) {
        define('_SRV_WEBROOT', $dir . '/');
    }
    if (is_file($dir . '/conf/config.php')) {
        include_once $dir . '/conf/config.php';
        if (defined('_SYSTEM_DATABASE_HOST') && defined('_SYSTEM_DATABASE_DATABASE')) {
            return array(_SYSTEM_DATABASE_HOST, _SYSTEM_DATABASE_USER, _SYSTEM_DATABASE_PWD, _SYSTEM_DATABASE_DATABASE, defined('DB_PREFIX') ? rtrim(DB_PREFIX, '_') . '_' : null);
        }
    }
    foreach (array('/includes/local/configure.php', '/includes/configure.php') as $file) {
        if (is_file($dir . $file)) {
            include_once $dir . $file;
            if (defined('DB_SERVER') && defined('DB_DATABASE')) {
                return array(DB_SERVER, DB_SERVER_USERNAME, DB_SERVER_PASSWORD, DB_DATABASE, null);
            }
        }
    }
    foreach (array('/includes/OSC/Conf/global.php', '/includes/OSC/Conf/Shop.php') as $file) {
        $text = is_file($dir . $file) ? (string) file_get_contents($dir . $file) : '';
        $found = array();
        foreach (array('db_server', 'db_server_username', 'db_server_password', 'db_database', 'db_table_prefix') as $name) {
            if (preg_match('/^\s*' . $name . '\s*=\s*(?:"([^"]*)"|([^\r\n;]*))/m', $text, $m)) {
                $found[] = isset($m[2]) ? trim($m[2]) : $m[1];
            }
        }
        if (count($found) >= 4) {
            return array($found[0], $found[1], $found[2], $found[3], isset($found[4]) ? $found[4] : null);
        }
    }
    return null;
}

function nr_connect($config)
{
    if (!function_exists('mysqli_init')) {
        nr_send(500, array('error' => 'mysqli'));
    }
    mysqli_report(MYSQLI_REPORT_OFF);
    $host = (string) $config[0];
    $port = 0;
    $socket = null;
    if (strpos($host, 'p:') === 0) {
        $host = substr($host, 2);
    }
    if (preg_match('~^([^:]*):(\d+)$~', $host, $m)) {
        $host = $m[1];
        $port = (int) $m[2];
    } elseif (preg_match('~^([^:]*):(/.+)$~', $host, $m)) {
        $host = $m[1];
        $socket = $m[2];
    }
    $db = mysqli_init();
    $ok = $socket === null
        ? ($port > 0 ? @mysqli_real_connect($db, $host, $config[1], $config[2], $config[3], $port) : @mysqli_real_connect($db, $host, $config[1], $config[2], $config[3]))
        : @mysqli_real_connect($db, $host, $config[1], $config[2], $config[3], 0, $socket);
    if (!$ok) {
        nr_send(500, array('error' => 'db'));
    }
    if (!@mysqli_set_charset($db, 'utf8mb4')) {
        @mysqli_set_charset($db, 'utf8');
    }
    /* Ab hier lehnt die Datenbank jede Änderung ab. Sehr alte Versionen kennen das nicht. */
    @mysqli_query($db, 'SET SESSION TRANSACTION READ ONLY');
    @mysqli_query($db, 'SET SESSION SQL_BIG_SELECTS = 1');
    return $db;
}

function nr_rows($db, $sql)
{
    $out = array();
    $result = @mysqli_query($db, $sql);
    /* Lieber eine klare Absage als eine Bestellung, der etwas fehlt. */
    if (!is_object($result)) {
        nr_send(500, array('error' => 'query', 'code' => mysqli_errno($db)));
    }
    while ($row = mysqli_fetch_assoc($result)) {
        $out[] = $row;
    }
    mysqli_free_result($result);
    return $out;
}

/* Nur diese Spalten verlassen den Shop, und nur, wenn es sie gibt. */
function nr_cols($db, $table, $want)
{
    $have = array();
    foreach (nr_rows($db, 'SHOW COLUMNS FROM ' . nr_name($table)) as $row) {
        $have[] = reset($row);
    }
    return array_values(array_intersect($want, $have));
}

function nr_name($name)
{
    return chr(96) . str_replace(chr(96), '', $name) . chr(96);
}

function nr_select($cols)
{
    return implode(', ', array_map('nr_name', $cols));
}

/* Vorsatz der Tabellen und Art des Shops. In einer Datenbank können mehrere Shops liegen. */
function nr_shop($db, $known)
{
    $tables = array();
    foreach (nr_rows($db, 'SHOW TABLES') as $row) {
        $tables[] = reset($row);
    }
    $best = null;
    foreach ($tables as $table) {
        if (preg_match('/^(.*)orders_products$/', $table, $m) && in_array($m[1] . 'orders', $tables, true) && in_array($m[1] . 'orders_total', $tables, true) && ($best === null || $m[1] === $known || ($best !== $known && strlen($m[1]) < strlen($best)))) {
            $best = $m[1];
        }
    }
    if ($best === null) {
        nr_send(500, array('error' => 'tables'));
    }
    $kind = 'osc';
    if (nr_cols($db, $best . 'orders_total', array('orders_total_price'))) {
        $kind = 'xt';
    } elseif (nr_cols($db, $best . 'orders_products', array('allow_tax'))) {
        $kind = 'xtc';
    }
    return array($best, $kind, $tables);
}

function nr_setting($db, $p, $tables, $key)
{
    if (!in_array($p . 'configuration', $tables, true)) {
        return '';
    }
    $rows = nr_rows($db, 'SELECT configuration_value v FROM ' . nr_name($p . 'configuration') . " WHERE configuration_key = '" . $key . "' LIMIT 1");
    return $rows ? (string) $rows[0]['v'] : '';
}

$nr_key = nr_post('key');
if ($nr_key === '' || !nr_same(hash('sha256', $nr_key), '@@HASH@@')) {
    nr_send(403, array('error' => 'key'));
}
$nr_config = null;
try {
    $nr_config = nr_config();
} catch (Exception $e) {
    $nr_config = null;
} catch (Throwable $e) {
    $nr_config = null;
}
error_reporting(0);
if ($nr_config === null) {
    nr_send(500, array('error' => 'config'));
}
$db = nr_connect($nr_config);
list($p, $kind, $tables) = nr_shop($db, $nr_config[4]);
$out = array('v' => @@VERSION@@, 'kind' => $kind);

if (nr_post('do') === 'hello') {
    $out['base'] = nr_setting($db, $p, $tables, 'DEFAULT_CURRENCY');
    if ($kind === 'xt') {
        $out['statuses'] = nr_rows($db, 'SELECT d.status_id id, d.status_name name, d.language_code code FROM ' . nr_name($p . 'system_status') . ' s JOIN ' . nr_name($p . 'system_status_description') . " d ON d.status_id = s.status_id WHERE s.status_class = 'order_status' ORDER BY d.status_id");
    } else {
        $out['statuses'] = nr_rows($db, 'SELECT s.orders_status_id id, s.orders_status_name name, l.code code FROM ' . nr_name($p . 'orders_status') . ' s LEFT JOIN ' . nr_name($p . 'languages') . ' l ON l.languages_id = s.language_id ORDER BY s.orders_status_id');
    }
    nr_send(200, $out);
}
if (nr_post('do') !== 'orders') {
    nr_send(400, array('error' => 'do'));
}

$date = '/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/';
$from = nr_post('from');
$since = nr_post('since');
if (!preg_match($date, $from) || !preg_match($date, $since)) {
    nr_send(400, array('error' => 'date'));
}
$after = (int) nr_post('after');
$size = max(1, min(200, (int) nr_post('size')));

$want = array('orders_id', 'customers_vat_id', 'customers_company_vat', 'customers_email_address', 'payment_method', 'payment_class', 'payment_code', 'subpayment_code', 'currency', 'currency_code', 'currency_value', 'orders_status', 'date_purchased', 'last_modified');
foreach (array('customers_', 'delivery_', 'billing_') as $who) {
    foreach (array('name', 'firstname', 'lastname', 'company', 'company_2', 'street_address', 'house_number', 'additional_info', 'suburb', 'postcode', 'city', 'country', 'country_code', 'country_iso_code_2') as $what) {
        $want[] = $who . $what;
    }
}
$cols = nr_cols($db, $p . 'orders', $want);
$changed = in_array('last_modified', $cols, true) ? 'CASE WHEN last_modified IS NULL OR last_modified < date_purchased THEN date_purchased ELSE last_modified END' : 'date_purchased';
$source = nr_name($p . 'orders');
if (in_array($p . 'orders_status_history', $tables, true)) {
    /* Manche Zahlungs- und Versandmodule ändern den Status, ohne die Bestellung als geändert zu kennzeichnen. */
    $source .= ' LEFT JOIN (SELECT orders_id AS nr_id, MAX(date_added) AS nr_at FROM ' . nr_name($p . 'orders_status_history') . " WHERE date_added >= '" . $since . "' GROUP BY orders_id) nr_history ON nr_id = orders_id";
    $changed = 'CASE WHEN nr_at IS NOT NULL AND nr_at > (' . $changed . ') THEN nr_at ELSE ' . $changed . ' END';
}
$rows = nr_rows($db, 'SELECT ' . nr_select($cols) . ', ' . $changed . ' AS nr_changed FROM ' . $source . " WHERE date_purchased >= '" . $from . "' AND (" . $changed . " > '" . $since . "' OR (" . $changed . " = '" . $since . "' AND orders_id > " . $after . ')) ORDER BY nr_changed, orders_id LIMIT ' . ($size + 1));
$out['more'] = count($rows) > $size;
$out['orders'] = array_slice($rows, 0, $size);
$ids = array();
$names = array();
foreach ($out['orders'] as $row) {
    $ids[] = (int) $row['orders_id'];
    foreach (array('customers_country', 'delivery_country', 'billing_country') as $col) {
        if (!empty($row[$col])) {
            $names[$row[$col]] = "'" . mysqli_real_escape_string($db, $row[$col]) . "'";
        }
    }
}
$parts = array(
    'products' => array('orders_products', array('orders_products_id', 'orders_id', 'products_model', 'products_ean', 'products_name', 'products_price', 'final_price', 'products_discount', 'products_tax', 'products_quantity', 'allow_tax'), 'orders_products_id'),
    'attributes' => array('orders_products_attributes', array('orders_id', 'orders_products_id', 'products_options', 'products_options_values'), 'orders_products_attributes_id'),
    'totals' => array('orders_total', array('orders_id', 'title', 'text', 'value', 'class', 'sort_order', 'orders_total_key', 'orders_total_name', 'orders_total_price', 'orders_total_tax', 'orders_total_quantity', 'allow_tax'), 'orders_total_id'),
    'history' => array('orders_status_history', array('orders_id', 'orders_status_id', 'date_added'), 'orders_status_history_id'),
    'stats' => array('orders_stats', array('orders_id', 'orders_stats_price'), 'orders_id'),
);
foreach ($parts as $name => $part) {
    $out[$name] = array();
    if ($ids && in_array($p . $part[0], $tables, true)) {
        $cols = nr_cols($db, $p . $part[0], $part[1]);
        if ($cols) {
            $out[$name] = nr_rows($db, 'SELECT ' . nr_select($cols) . ' FROM ' . nr_name($p . $part[0]) . ' WHERE orders_id IN (' . implode(',', $ids) . ') ORDER BY ' . nr_name($part[2]));
        }
    }
}
$out['lands'] = array();
if ($names && $kind !== 'xt' && in_array($p . 'countries', $tables, true)) {
    $out['lands'] = nr_rows($db, 'SELECT DISTINCT countries_name name, countries_iso_code_2 code FROM ' . nr_name($p . 'countries') . ' WHERE countries_name IN (' . implode(',', $names) . ')');
}
nr_send(200, $out);
`

/** Die fertige Datei. `hash` ist der SHA-256 des Schlüssels in Kleinbuchstaben. */
export function connectorFile(hash: string): string {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('hash')
  return PHP.replace('@@HASH@@', hash).replace('@@VERSION@@', String(CONNECTOR_VERSION))
}
