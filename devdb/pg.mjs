// Local development PostgreSQL (embedded binaries, no Docker/Homebrew needed).
//   node pg.mjs start   -> initialises ./data on first run, then runs Postgres in the foreground
//   node pg.mjs stop    -> sends SIGTERM to a running instance (via data/postmaster.pid)
import EmbeddedPostgres from 'embedded-postgres'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const dataDir = path.join(here, 'data')
const PORT = Number(process.env.PGPORT ?? 54329)
const USER = process.env.PGUSER ?? 'starfinance'
const PASSWORD = process.env.PGPASSWORD ?? 'starfinance'
const DATABASES = ['starfinance', 'starfinance_test']

const cmd = process.argv[2] ?? 'start'

if (cmd === 'stop') {
  const pidFile = path.join(dataDir, 'postmaster.pid')
  if (!fs.existsSync(pidFile)) {
    console.log('No running instance found.')
    process.exit(0)
  }
  const pid = Number(fs.readFileSync(pidFile, 'utf8').split('\n')[0])
  process.kill(pid, 'SIGTERM')
  console.log(`Sent SIGTERM to postgres (pid ${pid}).`)
  process.exit(0)
}

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: USER,
  password: PASSWORD,
  port: PORT,
  persistent: true,
})

const fresh = !fs.existsSync(path.join(dataDir, 'PG_VERSION'))
if (fresh) await pg.initialise()
await pg.start()
for (const name of DATABASES) {
  try {
    await pg.createDatabase(name)
    console.log(`Created database ${name}`)
  } catch (e) {
    // already exists
  }
}
console.log(`PostgreSQL ready on postgresql://${USER}:${PASSWORD}@localhost:${PORT}/starfinance`)

const shutdown = async () => {
  await pg.stop()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
setInterval(() => {}, 1 << 30)
