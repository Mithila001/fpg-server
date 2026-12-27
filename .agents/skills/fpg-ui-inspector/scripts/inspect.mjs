import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, stat, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [mode, route, selector, fixturePath] = process.argv.slice(2);
const origin = 'http://localhost:5173';
let browser;
try {
  if (mode === 'fixtures') {
    const dir = fileURLToPath(new URL('../../../../fpg-client/dev/fixtures/floor-plans/', import.meta.url));
    const files = await readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    console.log(JSON.stringify(files.filter(name => /^[a-zA-Z0-9_-]+\.json$/.test(name)).sort().map(name => ({name:name.slice(0,-5),route:'/workspace?fixture='+name.slice(0,-5)}))));
  } else {
  if (!['screenshot', 'elements', 'inspect', 'scene', 'actions'].includes(mode) || !route?.startsWith('/') || (['inspect','actions'].includes(mode) && !selector)) throw Error('Usage: inspect.mjs screenshot|elements|inspect|scene|actions /route [selector/group/JSON]');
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
  if (url.pathname === '/workspace' && url.searchParams.has('fixture')) {
    await page.getByRole('heading', { name: 'Floor plan ready', exact: true }).waitFor({ timeout: 10000 });
  }
  await page.waitForTimeout(500);
  if (fixturePath) {
    if (mode !== 'actions' || route !== '/workspace') throw Error('Fixture requires actions /workspace');
    if ((await stat(fixturePath)).size > 10 * 1024 * 1024) throw Error('Fixture exceeds 10 MiB');
    const record = JSON.parse(await readFile(fixturePath, 'utf8'));
    if (!record || record.schemaVersion !== 1 || typeof record.id !== 'string' || typeof record.result?.job_id !== 'string') throw Error('Expected a schemaVersion 1 saved-plan record');
    await page.evaluate(record => new Promise((resolve,reject) => {
      const request = indexedDB.open('fpg-saved-floor-plans',1);
      request.onupgradeneeded = () => request.result.createObjectStore('plans',{keyPath:'id'});
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db=request.result;
        const tx=db.transaction('plans','readwrite');
        tx.objectStore('plans').put(record);
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onabort=()=>{db.close();reject(tx.error);};
      };
    }),record);
  }
  const scene = async group => page.locator('.viewport-surface canvas').evaluate((canvas, group) => {
    if (typeof canvas.__fpgInspect !== 'function') throw Error('Scene diagnostics unavailable (requires development viewport)');
    return canvas.__fpgInspect(group);
  }, group);
  const screenshot = async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'fpg-ui-')), 'viewport.png');
    await page.screenshot({ path, timeout: 5000 });
    return path;
  };
  if (mode === 'scene') {
    console.log(JSON.stringify(await scene(selector)));
  } else if (mode === 'actions') {
    const actions = JSON.parse(selector.startsWith('@') ? await readFile(selector.slice(1), 'utf8') : selector);
    if (!Array.isArray(actions) || !actions.length || actions.length > 8) throw Error('Provide 1-8 actions');
    const allowed = ['click','drag','scroll','screenshot','scene','fill','select','check','openSaved'];
    const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && p[0]>=0 && p[0]<1440 && p[1]>=0 && p[1]<900;
    for (const a of actions) {
      if (!a || !allowed.includes(a.op)) throw Error('Unsupported action');
      if (['click','fill','scroll','select','check'].includes(a.op) && (typeof a.selector !== 'string' || !a.selector || a.selector.length > 200)) throw Error('Invalid selector');
      if (a.op==='drag' && (!point(a.from)||!point(a.to))) throw Error('Invalid drag coordinates');
      if (['fill','select'].includes(a.op) && (typeof a.value !== 'string'||a.value.length>200)) throw Error('Invalid fill value');
      if (a.op==='check' && typeof a.checked!=='boolean') throw Error('Expected checked boolean');
      if (a.op==='openSaved' && !fixturePath) throw Error('openSaved requires fixture');
      if (a.op==='scroll' && (!Number.isFinite(a.dy)||Math.abs(a.dy)>2000)) throw Error('Invalid scroll distance');
      if (a.op==='scene' && a.group!==undefined && !['land','envelope','floor2d','floor3d','grid'].includes(a.group)) throw Error('Invalid group');
    }
    // Permit local frontend assets (including lazy modules); block API and other origins.
    await page.unroute('**/*');
    await page.route('**/*', r => { const u=new URL(r.request().url()); return u.origin===origin && ['GET','HEAD'].includes(r.request().method()) && !u.pathname.startsWith('/api/') ? r.continue() : r.abort(); });
    const results = [];
    for (const a of actions) {
      if (a.op==='openSaved') {
        await page.getByRole('button',{name:'Saved floor plans',exact:true}).click();
        await page.locator('.saved-plans-dialog .saved-plan-open').click();
        await page.locator('.viewport-caption').filter({hasText:'Selected floor plan'}).waitFor();
      } else if (a.op==='select' || a.op==='check') {
        const target=page.locator(a.selector);
        if (!await target.evaluate((el,op)=>!!el.closest('.workspace-panel') && (op==='select' ? el instanceof HTMLSelectElement : el instanceof HTMLInputElement && ['checkbox','radio'].includes(el.type)),a.op)) throw Error('Expected workspace panel select or checkbox/radio');
        if (a.op==='select') await target.selectOption(a.value); else await target.setChecked(a.checked);
      } else if (a.op==='click') {
        const target=page.locator(a.selector);
        if (!await target.evaluate(el=>!!el.closest('.workspace-controls,.viewport-controls,.workspace-panel,dialog,nav') && el instanceof HTMLButtonElement && el.type==='button' && !el.matches('.destructive-button') && (el.getAttribute('aria-label') === 'Saved floor plans' || !/\b(delete|remove|generate|save|retry)\b|cancel generation/i.test((el.getAttribute('aria-label')||'')+' '+(el.title||'')+' '+el.textContent)))) throw Error('Button is outside permitted non-destructive UI scope');
        await target.click();
      } else if (a.op==='fill') {
        const target=page.locator(a.selector);
        if (!await target.evaluate(el=>el instanceof HTMLInputElement && ['number','range','text'].includes(el.type) && !!el.closest('.workspace-panel'))) throw Error('Only workspace panel inputs may be filled');
        await target.fill(a.value);
      } else if (a.op==='drag') {
        const rect=await page.locator('.viewport-surface canvas').boundingBox();
        if (!rect || ![a.from,a.to].every(([x,y])=>x>=rect.x&&x<rect.x+rect.width&&y>=rect.y&&y<rect.y+rect.height)) throw Error('Drag must remain inside canvas');
        await page.mouse.move(...a.from); await page.mouse.down();
        try { await page.mouse.move(...a.to,{steps:8}); } finally { await page.mouse.up(); }
      } else if (a.op==='scroll') {
        await page.locator(a.selector).evaluate((el,dy)=>el.scrollBy(0,dy),a.dy);
      } else if (a.op==='screenshot') results.push({screenshot:await screenshot()});
      else if (a.op==='scene') results.push({scene:await scene(a.group)});
      await page.waitForTimeout(150);
    }
    console.log(JSON.stringify({completed:actions.length,results}));
  } else if (mode === 'screenshot') {
    console.log(await screenshot());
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
  }
} catch (error) {
  console.error(String(error.message).split('\n')[0]);
  process.exitCode = 1;
} finally { await browser?.close(); }
