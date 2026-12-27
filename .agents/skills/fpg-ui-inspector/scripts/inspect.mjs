import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [mode, route, selector] = process.argv.slice(2);
const origin = 'http://localhost:5173';
let browser;
try {
  if (!['screenshot', 'elements', 'inspect'].includes(mode) || !route?.startsWith('/') || (mode === 'inspect' && !selector)) throw Error('Usage: inspect.mjs screenshot|elements|inspect /route [CSS selector]');
  const url = new URL(route, origin);
  if (url.origin !== origin) throw Error('Only local frontend routes are allowed');
  const require = createRequire(fileURLToPath(new URL('../../../../fpg-client/package.json', import.meta.url)));
  const { chromium } = require('playwright');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(5000);
  await page.route('**/*', r => {
    const u = new URL(r.request().url());
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    return (r.request().isNavigationRequest() ? u.origin === origin : local && ['GET','HEAD','OPTIONS'].includes(r.request().method())) ? r.continue() : r.abort();
  });
  const response = await page.goto(url.href, { waitUntil: 'load', timeout: 15000 });
  if (!response?.ok()) throw Error('Frontend HTTP status: ' + response?.status());
  await page.locator('#root > *').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(500);
  if (mode === 'screenshot') {
    const path = join(await mkdtemp(join(tmpdir(), 'fpg-ui-')), 'viewport.png');
    await page.screenshot({ path, timeout: 5000 });
    console.log(path);
  } else if (mode === 'elements') {
    const rows = await page.locator('header,nav,main,aside,section,footer,h1,h2,h3,button,a,input,select,textarea,canvas,[role]').evaluateAll(nodes => nodes.flatMap(el => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      if (!r.width || !r.height || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth || s.visibility !== 'visible' || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return [];
      const label = el.getAttribute('aria-label') || el.getAttribute('title') || (el.matches('button,a,h1,h2,h3') ? el.textContent : '') || '';
      return [{ tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || undefined, label: label.trim().replace(/\s+/g,' ').slice(0,80), rect: [r.x,r.y,r.width,r.height].map(Math.round) }];
    }).slice(0,30));
    console.log(JSON.stringify(rows));
  } else {
    const result = await page.locator(selector).evaluate(el => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      const keys = ['display','position','flexDirection','alignItems','justifyContent','gridTemplateColumns','gap','padding','margin','backgroundColor','color','fontSize','fontWeight','lineHeight','borderRadius','overflow'];
      return { tag: el.tagName.toLowerCase(), rect: [r.x,r.y,r.width,r.height].map(Math.round), styles: Object.fromEntries(keys.map(k => [k,s[k]])) };
    });
    console.log(JSON.stringify(result));
  }
} catch (error) {
  console.error(String(error.message).split('\n')[0]);
  process.exitCode = 1;
} finally { await browser?.close(); }
