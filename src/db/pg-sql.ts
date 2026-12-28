/** Übersetzt das SQL des Programms nach PostgreSQL. Die Dienste schreiben überall dasselbe SQL, die Unterschiede stehen nur hier. */
const TOKEN = /'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\?\d*|[A-Za-z_]\w*|\d+(?:\.\d+)?|<>|<=|>=|\|\||\s+|[^]/g
const blank = (t: string | undefined): boolean => t !== undefined && (/^\s+$/.test(t) || t.startsWith('--'))
const split = (sql: string): string[] => sql.match(TOKEN) ?? []
/** Nächstes Wort oder Zeichen hinter i, ohne Leerraum */
const after = (t: string[], i: number): number => { let n = i + 1; while (blank(t[n])) n++; return n }
const before = (t: string[], i: number): number => { let n = i - 1; while (blank(t[n])) n--; return n }
/** Klammer, die zu der öffnenden an Stelle i gehört */
const closing = (t: string[], i: number): number => { let d = 0; for (let n = i; n < t.length; n++) { if (t[n] === '(') d++; else if (t[n] === ')' && --d === 0) return n } return t.length - 1 }

function rewrite(t: string[]): string {
  let bound = 0
  for (let i = 0; i < t.length; i++) {
    const w = t[i]
    if (w[0] === '?') { bound = w.length > 1 ? Math.max(bound, Number(w.slice(1))) : bound + 1; t[i] = `$${w.length > 1 ? w.slice(1) : bound}` }
    else if (w === 'LIKE') t[i] = 'ILIKE'
    else if (w === 'x' && t[i + 1]?.[0] === "'") { t[i] = `'\\x${t[i + 1].slice(1)}::bytea`; t[i + 1] = '' }
    else if (w === 'INTEGER' && t[before(t, i)] === 'AS') t[i] = 'BIGINT'
    else if (w === 'json_each') t[i] = 'nr_each'
    else if (w === 'json_extract') {
      // Die Funktion liefert immer Text, auch für Zahlen und Ja/Nein.
      const eq = after(t, closing(t, after(t, i))), n = after(t, eq)
      if (t[eq] === '=' && /^\d+$/.test(t[n] ?? '')) t[n] = `'${t[n]}'`
    } else if (w === 'IS') {
      const n = after(t, i), not = t[n] === 'NOT', x = not ? after(t, n) : n
      if (!['NULL', 'DISTINCT', 'TRUE', 'FALSE'].includes(t[x])) { t[i] = not ? 'IS DISTINCT FROM' : 'IS NOT DISTINCT FROM'; if (not) t[n] = '' }
    } else if (/^[A-Za-z_]\w*$/.test(w) && /[a-z]/.test(w) && /[A-Z]/.test(w)) t[i] = `"${w}"`
  }
  return t.join('')
}
export const query = (sql: string): string => rewrite(split(sql))

/** Zerlegt ein Skript in einzelne Anweisungen. In einem Trigger beendet erst das Semikolon hinter END die Anweisung. */
export function statements(script: string): string[][] {
  const out: string[][] = []; let cur: string[] = []
  const trigger = () => { const a = after(cur, -1); return cur[a] === 'CREATE' && cur[after(cur, a)] === 'TRIGGER' }
  for (const t of split(script)) {
    if (t.startsWith('--')) continue
    if (t === ';' && (!trigger() || cur[before(cur, cur.length)] === 'END')) { if (cur.some((x) => !blank(x))) out.push(cur); cur = []; continue }
    cur.push(t)
  }
  if (cur.some((x) => !blank(x))) out.push(cur)
  return out
}

const TYPES: Record<string, string> = { INTEGER: 'BIGINT', TEXT: 'TEXT COLLATE "C"', BLOB: 'BYTEA' }
const TRIGGER = /^\s*CREATE TRIGGER (\w+) BEFORE (INSERT|UPDATE|DELETE)(?: OF ([\w, ]+?))? ON (\w+)(?:\s+WHEN ([^]+?))?\s+BEGIN SELECT RAISE\(ABORT, 'LOCKED'\); END\s*$/
/** Spalten anlegen: andere Typnamen, Fremdschlüssel kommen gesammelt ans Ende, weil manche Tabelle erst später entsteht. */
function columns(t: string[], table: string, links: string[], tail: string[]): string {
  let column = '', depth = 0, start = t.includes('ADD')
  for (let i = 0; i < t.length; i++) {
    const w = t[i]
    if (w === '(') { depth++; if (depth === 1) start = true; continue }
    if (w === ')') { depth--; continue }
    if (w === ',' && depth === 1) { start = true; continue }
    if (blank(w)) continue
    if (start && !['ALTER', 'TABLE', 'ADD', 'COLUMN', table].includes(w)) { column = w; start = false; continue }
    if (w === 'STRICT' && depth === 0) t[i] = ''
    else if (w === 'AUTOINCREMENT') { t[i] = ''; tail.push(`CREATE TRIGGER aa_id BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION nr_auto()`) }
    else if (w === 'PRIMARY' && column === 'id' && depth === 1 && t[before(t, i)] === TYPES.INTEGER && t[after(t, after(t, i))] !== 'AUTOINCREMENT') tail.push(`CREATE FUNCTION ${table}_next() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN SELECT coalesce(max(id), 0) + 1 INTO NEW.id FROM ${table}; RETURN NEW; END $$`, `CREATE TRIGGER aa_id BEFORE INSERT ON ${table} FOR EACH ROW WHEN (NEW.id IS NULL) EXECUTE FUNCTION ${table}_next()`)
    else if (w in TYPES) t[i] = TYPES[w]
    else if (w === 'REFERENCES') {
      let end = closing(t, i); const on = after(t, end)
      if (t[on] === 'ON') { end = after(t, after(t, on)); if (t[end] === 'SET') end = after(t, end) }
      links.push(`ALTER TABLE ${table} ADD FOREIGN KEY (${column}) ${t.slice(i, end + 1).join('')}`); t.fill('', i, end + 1); i = end
    }
  }
  return t.join('')
}
/** Übersetzt ein Skript aus MIGRATIONS oder einzelne Anweisungen. `tables` nennt zu jedem Trigger seine Tabelle. */
export function script(sql: string, tables: Map<string, string> = new Map()): string[] {
  const out: string[] = [], links: string[] = []
  for (const t of statements(sql)) {
    const a = after(t, -1), b = after(t, a), c = after(t, b), text = t.join('').trim()
    if (t[a] === 'CREATE' && t[b] === 'TABLE') { const tail: string[] = []; out.push(columns(t, t[c], links, tail), ...tail) }
    else if (t[a] === 'ALTER' && t.includes('ADD')) out.push(columns(t, t[c], links, []))
    else if (t[a] === 'CREATE' && t[b] === 'TRIGGER') {
      const m = TRIGGER.exec(text); if (!m) throw new Error(`Trigger nicht übersetzbar: ${text.slice(0, 80)}`)
      const [, name, event, of, table, when] = m, cond = when && query(when), on = `CREATE TRIGGER ${name} BEFORE ${event}${of ? ` OF ${of}` : ''} ON ${table} FOR EACH ROW`
      tables.set(name, table)
      if (!cond) out.push(`${on} EXECUTE FUNCTION nr_locked()`)
      else if (!/\bSELECT\b/.test(cond)) out.push(`${on} WHEN (${cond}) EXECUTE FUNCTION nr_locked()`)
      // Eine Bedingung mit Abfrage erlaubt PostgreSQL nur in einer Funktion.
      else out.push(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $nr$ BEGIN IF ${cond} THEN RAISE EXCEPTION 'LOCKED'; END IF; RETURN ${event === 'DELETE' ? 'OLD' : 'NEW'}; END $nr$`, `${on} EXECUTE FUNCTION ${name}()`)
      if (event === 'DELETE') out.push(`CREATE OR REPLACE TRIGGER ${table}_no_truncate BEFORE TRUNCATE ON ${table} EXECUTE FUNCTION nr_locked()`)
    } else if (t[a] === 'DROP' && t[b] === 'TRIGGER') { const name = t[before(t, t.length)], table = tables.get(name); if (!table) throw new Error(`no such trigger: ${name}`); out.push(`${text} ON ${table}`) }
    else if (text === 'BEGIN IMMEDIATE') out.push('BEGIN')
    else out.push(rewrite(t))
  }
  return [...out, ...links]
}

/** Funktionen, die SQLite mitbringt und PostgreSQL nicht. Sie liegen einmal je Datenbank im Schema nr. nr_json entschärft Zeichen, an denen PostgreSQL sonst scheitert: Ein einziger solcher Beleg aus einem alten Bestand würde ganze Listen sperren. */
export const SUPPORT = String.raw`
CREATE SCHEMA IF NOT EXISTS nr;
CREATE OR REPLACE FUNCTION nr.nr_locked() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'LOCKED'; END $$;
CREATE OR REPLACE FUNCTION nr.nr_auto() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE last bigint; BEGIN
  SELECT value INTO last FROM nr_meta WHERE key = TG_TABLE_NAME;
  IF NEW.id IS NULL THEN NEW.id := coalesce(last, 0) + 1; END IF;
  INSERT INTO nr_meta (key, value) VALUES (TG_TABLE_NAME, NEW.id) ON CONFLICT (key) DO UPDATE SET value = greatest(nr_meta.value, excluded.value); RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION nr.nr_json(d text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT CASE WHEN strpos(d, '\u0000') = 0 AND strpos(d, '\ud') = 0 THEN d ELSE regexp_replace(d, '(?<!\\)((?:\\\\)*)\\u(?:0000|d[89a-f][0-9a-f]{2})', '\1?', 'g') END $$;
CREATE OR REPLACE FUNCTION nr.nr_plain(v json) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT CASE json_typeof(v) WHEN 'null' THEN NULL WHEN 'boolean' THEN CASE v::text WHEN 'true' THEN '1' ELSE '0' END WHEN 'string' THEN v #>> '{}' ELSE v::text END $$;
CREATE OR REPLACE FUNCTION nr.json_extract(d text, p text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT nr.nr_plain(nr.nr_json(d)::json #> string_to_array(substr(p, 3), '.')) $$;
CREATE OR REPLACE FUNCTION nr.json_type(d text, p text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT json_typeof(nr.nr_json(d)::json #> string_to_array(substr(p, 3), '.')) $$;
CREATE OR REPLACE FUNCTION nr.nr_each(d text, p text DEFAULT '$.') RETURNS TABLE (value text) LANGUAGE sql IMMUTABLE AS $$ SELECT nr.nr_plain(e) FROM (SELECT CASE WHEN p = '$.' THEN nr.nr_json(d)::json ELSE nr.nr_json(d)::json #> string_to_array(substr(p, 3), '.') END j) x, json_array_elements(CASE json_typeof(j) WHEN 'array' THEN j ELSE '[]' END) e $$;
CREATE OR REPLACE FUNCTION nr.json_remove(d text, VARIADIC p text[]) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$ DECLARE j jsonb := nr.nr_json(d)::jsonb; x text; BEGIN FOREACH x IN ARRAY p LOOP j := j #- string_to_array(substr(x, 3), '.'); END LOOP; RETURN j::text; END $$;
CREATE OR REPLACE FUNCTION nr.json_set(d text, p text, v text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT jsonb_set(nr.nr_json(d)::jsonb, string_to_array(substr(p, 3), '.'), coalesce(to_jsonb(v), 'null'))::text $$;
CREATE OR REPLACE FUNCTION nr.json_insert(d text, p text, v text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT jsonb_insert(nr.nr_json(d)::jsonb, string_to_array(substr(replace(p, '[#]', '.-1'), 3), '.'), to_jsonb(v), true)::text $$;
`
