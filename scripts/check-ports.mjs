// Checks that every *_PORT in .env (or .env.example, if there is no .env) is free, or already used by this Compose project.
// Usage: node scripts/check-ports.mjs
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const envFile = existsSync(`${root}/.env`) ? `${root}/.env` : `${root}/.env.example`

const ports = readFileSync(envFile, 'utf8')
  .split(/\r?\n/)
  .map((line) => /^\s*([A-Z0-9_]+_PORT)\s*=\s*(\S*)/.exec(line))
  .filter(Boolean)
  .map(([, name, value]) => ({ name, port: Number(value) }))

function ownPorts() {
  try {
    const out = execFileSync('docker', ['compose', 'ps', '--format', 'json'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return new Set(
      out
        .split(/\r?\n/)
        .filter(Boolean)
        .flatMap((line) => JSON.parse(line).Publishers ?? [])
        .map((publisher) => publisher.PublishedPort),
    )
  } catch {
    return new Set()
  }
}

// On Windows a bind can succeed next to an existing wildcard listener, so also try to connect.
function accepts(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host })
    const done = (result) => {
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(1000, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

// Catches ports that have no listener but cannot be used, such as Windows excluded ranges.
function bindError(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', (error) => resolve(error.code))
    server.listen({ port, host: '127.0.0.1' }, () => server.close(() => resolve(null)))
  })
}

const own = ownPorts()
const seen = new Map()
let failed = false

for (const { name, port } of ports) {
  let problem = null
  let note = 'free'
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    problem = 'not a valid port'
  } else if (seen.has(port)) {
    problem = `also set as ${seen.get(port)}`
  } else if (own.has(port)) {
    note = 'in use by this Compose project'
  } else if ((await accepts(port, '127.0.0.1')) || (await accepts(port, '::1'))) {
    problem = 'in use by another program'
  } else {
    const code = await bindError(port)
    if (code) problem = `cannot be used (${code})`
  }
  seen.set(port, name)
  failed ||= problem !== null
  console.log(`${problem ? 'FAIL' : 'ok  '} ${name}=${port} ${problem ?? note}`)
}

if (failed) {
  console.error('\nCopy .env.example to .env if needed, change the failing ports there and check again.')
  process.exit(1)
}
