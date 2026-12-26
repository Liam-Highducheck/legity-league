// Publishes an over-the-air update: npm run ota -- "what changed" [--channel production|preview] [--dry-run]
// Without --channel it goes to both: production (TestFlight and the stores) and preview (the Android APK link).
//
// Use this instead of `eas update`, which can ship an app that throws at launch: EAS has no variables stored for our
// environments, and Metro's shared cache can hold modules compiled without the EXPO_PUBLIC_* values. This builds with the values
// from eas.json and an empty cache, checks they are in the compiled bundles, and publishes exactly those files.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('..', import.meta.url))
const PLATFORMS = ['ios', 'android']
const CHANNELS = ['production', 'preview']
// thrown by src/lib/supabase.ts; the compiler drops it when the values are built in, so finding it means they are not
const MISSING_ENV = 'Missing EXPO_PUBLIC_SUPABASE_URL'

const fail = (msg) => {
  console.error(`\nNot published: ${msg}`)
  process.exit(1)
}

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: { channel: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
})
const dryRun = opts['dry-run']
const message = positionals.join(' ').trim()
if (!message && !dryRun) fail('say what changed, e.g. npm run ota -- "Fix the sleep chart"')
if (opts.channel != null && !CHANNELS.includes(opts.channel)) fail(`unknown channel "${opts.channel}" (${CHANNELS.join(' or ')})`)
const channels = opts.channel != null ? [opts.channel] : CHANNELS
if (!dryRun && execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim()) {
  fail('there are uncommitted changes, and they would ship too. Commit or stash them first.')
}

const { build } = JSON.parse(readFileSync(join(root, 'eas.json'), 'utf8'))
const envFor = (channel) => ({ ...build.base.env, ...build[channel].env })
const profile = envFor(channels[0])
// one build is published to every channel, so they must all be built with the same values
const sorted = (env) => JSON.stringify(Object.entries(env).sort())
if (channels.some((c) => sorted(envFor(c)) !== sorted(profile))) {
  fail('the channels have different settings in eas.json. Publish them one at a time with --channel.')
}
const publicValues = Object.entries(profile).filter(([name]) => name.startsWith('EXPO_PUBLIC_'))

const work = mkdtempSync(join(tmpdir(), 'legity-ota-'))
process.on('exit', () => rmSync(work, { recursive: true, force: true }))
const cache = join(work, 'cache')
const out = join(work, 'dist')
mkdirSync(cache)

const run = (args, env) => spawnSync('npx', args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...profile, ...env } }).status === 0

// Metro keeps its cache in TMPDIR, so an empty one is a clean build that leaves the shared cache alone
const exportArgs = ['expo', 'export', ...PLATFORMS.flatMap((p) => ['--platform', p]), '--output-dir', out]
if (!run(exportArgs, { TMPDIR: cache, EXPO_NO_DOTENV: '1' })) fail('the build failed.')

for (const platform of PLATFORMS) {
  const dir = join(out, '_expo/static/js', platform)
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.hbc')) : []
  if (!files.length) fail(`no ${platform} bundle was built.`)
  const bundle = Buffer.concat(files.map((f) => readFileSync(join(dir, f))))
  const missing = publicValues.filter(([, value]) => !bundle.includes(value)).map(([name]) => name)
  if (missing.length) fail(`the ${platform} bundle is missing ${missing.join(', ')}.`)
  if (bundle.includes(MISSING_ENV)) fail(`the ${platform} bundle was built without the Supabase settings and would crash at launch.`)
  console.log(`${platform}: settings are built in`)
}

if (dryRun) {
  console.log(`\nDry run for ${channels.join(' and ')}: checks passed, nothing published.`)
} else {
  const published = []
  for (const channel of channels) {
    const args = ['eas-cli', 'update', '--channel', channel, '--environment', channel, '--platform', 'all']
    if (!run([...args, '--skip-bundler', '--input-dir', out, '--message', message, '--non-interactive'])) {
      if (!published.length) fail('eas update failed (see above).')
      console.error(`\nPublished to ${published.join(', ')}, but not to ${channel} (see above). Retry with --channel ${channel}.`)
      process.exit(1)
    }
    published.push(channel)
  }
  console.log(`\nPublished to ${published.join(' and ')}.`)
}
