// Serves dist-demo like a static host: with the headers of _headers, compressed, and under a sub path if one is given.
//   node scripts/serve-demo.mjs [--port 15175] [--path /some/path/]
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'

const { values } = parseArgs({
  options: { port: { type: 'string', default: '15175' }, path: { type: 'string', default: '/' } },
})
const root = resolve(import.meta.dirname, '../dist-demo')
if (!existsSync(join(root, 'index.html'))) throw new Error('dist-demo is missing, run npm run build:demo first')

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.mjs': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
}
const COMPRESSED = new Set(['.css', '.html', '.js', '.json', '.mjs', '.txt', '.wasm'])

/** [path pattern, name, value]. A pattern can end with a star. */
const rules = []
let pattern
for (const line of readFileSync(join(root, '_headers'), 'utf8').split(/\r?\n/)) {
  if (!line.trim() || line.startsWith('#')) continue
  if (!/^\s/.test(line)) pattern = line.trim()
  else rules.push([pattern, ...line.trim().split(/:\s*(.*)/s)])
}
const matches = (rule, path) => (rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : rule === path)

const packed = new Map()
function fileAt(path) {
  const known = packed.get(path)
  if (known) return known
  const file = resolve(root, `.${path}`)
  const isInside = file.startsWith(root + sep) && path !== '/_headers'
  if (!isInside || !existsSync(file) || !statSync(file).isFile()) return undefined
  const plain = readFileSync(file)
  const entry = { plain, small: COMPRESSED.has(extname(file)) ? gzipSync(plain) : undefined, type: TYPES[extname(file)] }
  packed.set(path, entry)
  return entry
}

createServer((request, response) => {
  let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
  if (`${path}/` === values.path) return response.writeHead(301, { Location: values.path }).end()
  if (!path.startsWith(values.path)) return response.writeHead(404).end()
  path = `/${path.slice(values.path.length)}`
  const file = fileAt(path === '/' ? '/index.html' : path)
  const headers = { 'Cache-Control': 'public, max-age=0, must-revalidate' }
  for (const [rule, name, value] of rules) if (matches(rule, path)) headers[name] = value
  if (!file) return response.writeHead(404, headers).end()
  const isSmall = file.small && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '')
  const body = isSmall ? file.small : file.plain
  response
    .writeHead(200, {
      ...headers,
      'Content-Type': file.type ?? 'application/octet-stream',
      'Content-Length': body.length,
      Vary: 'Accept-Encoding',
      ...(isSmall && { 'Content-Encoding': 'gzip' }),
    })
    .end(request.method === 'HEAD' ? undefined : body)
}).listen(Number(values.port), '127.0.0.1', () => console.log(`http://127.0.0.1:${values.port}${values.path}`))
