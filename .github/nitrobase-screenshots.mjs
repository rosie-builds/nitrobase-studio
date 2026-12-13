// Captures screenshots of the running Nitro Base Studio stack.
// Used by .github/workflows/nitrobase-studio.yml (screenshots job).
// Everything here runs against a real local self-hosted Supabase stack.
//
// Two facts about self-hosted Studio that shape this script:
//  1. Studio sits behind the gateway's basic-auth filter (Envoy in this Supabase
//     version, Kong in older ones), so the browser must carry the dashboard
//     credentials or every page is a 401.
//  2. Self-hosted Studio has no sign-in form: /sign-in immediately redirects to
//     /project/default (see apps/studio/routes/_auth/sign-in.tsx, the IS_PLATFORM
//     branch). So the "logged in" state is the dashboard credentials plus a real
//     auth user created through the admin API, which is what the Auth users page
//     then lists.
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'

const BASE = process.env.BASE_URL || 'http://localhost:8000'
const ANON = process.env.ANON_KEY || ''
const SERVICE = process.env.SERVICE_ROLE_KEY || ''
const DASH_USER = process.env.DASHBOARD_USERNAME || 'supabase'
const DASH_PASS = process.env.DASHBOARD_PASSWORD || ''
const EMAIL = process.env.SHOT_EMAIL || 'nitro@base.local'
const PASSWORD = process.env.SHOT_PASSWORD || 'NitroBase!2026'

const OUT = 'screenshots'
await mkdir(OUT, { recursive: true })

const log = (...a) => console.log(new Date().toISOString(), ...a)
const results = []

if (!DASH_PASS) {
  console.error('DASHBOARD_PASSWORD is empty - Studio is behind basic auth, nothing to capture')
  process.exit(1)
}

async function ensureUser() {
  // Idempotent-ish: if the user is already there, GoTrue answers 422 and we move on.
  const res = await fetch(`${BASE}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
    },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD, email_confirm: true }),
  })
  log('admin create user:', res.status)
  if (!res.ok) log((await res.text()).slice(0, 400))
}

await ensureUser()

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
  colorScheme: 'dark',
  locale: 'en-US',
  httpCredentials: { username: DASH_USER, password: DASH_PASS },
})
const page = await context.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})

async function shot(name, url) {
  try {
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false })
    const status = page.url()
    // The document title carries the product name, which is the cheapest proof
    // the rebrand is live in the running app.
    const title = await page.title()
    log('captured', name, '|', url, '->', status, '|', title)
    results.push({ name, requested: url, landed: status, title, ok: true })
    return true
  } catch (e) {
    log('failed to capture', name, e.message)
    results.push({ name, requested: url, ok: false, error: e.message })
    return false
  }
}

async function visit(name, path, settleMs) {
  const url = `${BASE}${path}`
  try {
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 })
    const code = res ? res.status() : 0
    if (code >= 400) {
      log('HTTP', code, 'for', url)
      // Keep the evidence - an error page is worth looking at - but it never
      // counts as a captured screen, so it is not recorded as ok.
      try {
        await page.waitForTimeout(1500)
        await page.screenshot({ path: `${OUT}/${name}-http${code}.png` })
      } catch {
        // a broken page can also refuse to screenshot; the HTTP code is the record
      }
      results.push({ name, requested: url, status: code, ok: false, error: `HTTP ${code}` })
      return false
    }
    await page.waitForTimeout(settleMs)
    // A redirect to /sign-in or /maintenance means we are not looking at the app.
    const landed = new URL(page.url()).pathname
    if (landed === '/sign-in' || landed === '/maintenance') {
      log('unexpected redirect to', landed)
      results.push({ name, requested: url, landed, ok: false, error: `redirected to ${landed}` })
    }
    return await shot(name, path)
  } catch (e) {
    log('navigation error', path, e.message)
    results.push({ name, requested: url, ok: false, error: e.message })
    return false
  }
}

try {
  // 1. Project home - this is where /sign-in lands on a self-hosted instance.
  await visit('01-project-home', '/project/default', 9000)
  // 2. Table editor, showing the demo `customers` table seeded by the workflow.
  await visit('02-table-editor', '/project/default/editor', 12000)
  // 3. SQL editor.
  await visit('03-sql-editor', '/project/default/sql', 9000)
  // 4. Auth users - lists the real account created above.
  await visit('04-auth-users', '/project/default/auth/users', 9000)
  // 5. Storage.
  await visit('05-storage', '/project/default/storage/files', 9000)
  // 6. API keys (Legacy) - this stack runs in legacy JWT mode, so this page
  //    carries the real anon and service_role keys. The newer Publishable/Secret
  //    keys page is empty here by design and its copy reads like a
  //    misconfiguration, so that one is not captured. The route is
  //    /settings/api-keys/legacy; /settings/jwt-keys does not exist (404).
  await visit('06-api-keys', '/project/default/settings/api-keys/legacy', 9000)
  // 7. Database tables overview.
  await visit('07-database', '/project/default/database/tables', 9000)
} catch (e) {
  log('run error:', e.message)
  await shot('99-last-state', page.url())
} finally {
  await writeFile(`${OUT}/console-errors.json`, JSON.stringify(errors.slice(0, 50), null, 2))
  await writeFile(`${OUT}/capture-report.json`, JSON.stringify(results, null, 2))
  await browser.close()
}

const ok = results.filter((r) => r.ok).length
log(`captured ${ok}/${results.length}`)
for (const r of results) {
  log(r.ok ? 'OK  ' : 'FAIL', r.name, r.landed || r.error || '')
}
if (ok < 6) {
  console.error(`only ${ok} of ${results.length} screenshots came out - treating this as a failure`)
  process.exit(1)
}
