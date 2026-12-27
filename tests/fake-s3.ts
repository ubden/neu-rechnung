/** Kleiner S3-Speicher für Tests, nur auf 127.0.0.1. Prüft die Unterschrift jeder Anfrage unabhängig vom Programm. */
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PATIENT } from './fake-http.ts'

const h = (k: string | Buffer, s: string) => createHmac('sha256', k).update(s).digest()
export interface FakeS3 { url: string; accessKey: string; secret: string; region: string; buckets: Map<string, Map<string, Buffer>>; log: string[]; fail?: { status: number; code: string }; needsLocation?: boolean; refusesLocation?: boolean; listDenied?: boolean; /** So viele Anfragen lang reißt die Verbindung ab. */ drop?: number; close(): Promise<void> }
export async function fakeS3(region = 'eu-test-1', port = 0): Promise<FakeS3> {
  const s = { url: '', accessKey: randomBytes(10).toString('hex').toUpperCase(), secret: randomBytes(20).toString('hex'), region, buckets: new Map<string, Map<string, Buffer>>(), log: [] as string[] } as FakeS3
  const signed = (q: IncomingMessage, body: Buffer): string | null => {
    const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, ?SignedHeaders=([^,]+), ?Signature=([0-9a-f]{64})$/.exec(q.headers.authorization ?? '')
    if (!m) return 'AccessDenied'
    if (m[1] !== s.accessKey) return 'InvalidAccessKeyId'
    if (m[3] !== s.region) return 'AuthorizationHeaderMalformed'
    if (q.headers['x-amz-content-sha256'] !== createHash('sha256').update(body).digest('hex')) return 'XAmzContentSHA256Mismatch'
    const [path, query = ''] = q.url!.split('?'), date = String(q.headers['x-amz-date'])
    if (Math.abs(Date.now() - Date.parse(date.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z'))) > 15 * 60_000) return 'RequestTimeTooSkewed'
    const canonical = `${q.method}\n${path}\n${query.split('&').sort().join('&')}\n${m[4].split(';').map((n) => `${n}:${q.headers[n]}\n`).join('')}\n${m[4]}\n${q.headers['x-amz-content-sha256']}`
    const want = createHmac('sha256', h(h(h(h(`AWS4${s.secret}`, m[2]), s.region), 's3'), 'aws4_request')).update(`AWS4-HMAC-SHA256\n${date}\n${m[2]}/${s.region}/s3/aws4_request\n${createHash('sha256').update(canonical).digest('hex')}`).digest('hex')
    return want === m[5] ? null : 'SignatureDoesNotMatch'
  }
  const http = createServer(PATIENT, async (q, r) => {
    if (s.drop) { s.drop--; s.log.push('Abriss'); q.socket.destroy(); return }
    const parts: Buffer[] = []
    for await (const c of q) parts.push(c as Buffer)
    const body = Buffer.concat(parts), u = new URL(q.url!, 'http://x'), [, bucket, ...rest] = decodeURIComponent(u.pathname).split('/'), key = rest.join('/'), b = s.buckets.get(bucket)
    s.log.push(`${q.method} ${u.pathname}`)
    const err = (status: number, code: string) => { r.statusCode = status; r.end(`<?xml version="1.0"?><Error><Code>${code}</Code><Message>test</Message>${code === 'AuthorizationHeaderMalformed' ? `<Region>${s.region}</Region>` : ''}</Error>`) }
    const bad = signed(q, body)
    if (bad) return err(bad === 'AuthorizationHeaderMalformed' ? 400 : 403, bad)
    if (s.fail) return err(s.fail.status, s.fail.code)
    if (q.headers['transfer-encoding']) return err(501, 'NotImplemented')
    if (!bucket) return s.listDenied ? err(403, 'AccessDenied') : r.end(`<ListAllMyBucketsResult><Buckets>${[...s.buckets.keys()].map((n) => `<Bucket><Name>${n}</Name></Bucket>`).join('')}</Buckets></ListAllMyBucketsResult>`)
    if (q.method === 'PUT' && !key) {
      if (s.listDenied) return err(403, 'AccessDenied')
      if (s.needsLocation && !body.includes('<LocationConstraint>')) return err(400, 'IllegalLocationConstraintException')
      if (s.refusesLocation && body.length) return err(400, 'InvalidLocationConstraint')
      s.buckets.set(bucket, new Map()); return r.end()
    }
    if (!b) return err(404, 'NoSuchBucket')
    if (q.method === 'GET' && !key) { const p = u.searchParams.get('prefix') ?? ''; return r.end(`<ListBucketResult>${[...b].filter(([k]) => k.startsWith(p)).map(([k, v]) => `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key><Size>${v.length}</Size></Contents>`).join('')}</ListBucketResult>`) }
    if (q.method === 'PUT') { b.set(key, body); return r.end() }
    if (q.method === 'DELETE') { b.delete(key); r.statusCode = 204; return r.end() }
    const v = b.get(key)
    return v ? r.end(v) : err(404, 'NoSuchKey')
  })
  await new Promise<void>((ok) => http.listen(port, '127.0.0.1', ok))
  s.url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
  s.close = () => new Promise((ok) => { http.closeAllConnections(); http.close(() => ok()) })
  return s
}
