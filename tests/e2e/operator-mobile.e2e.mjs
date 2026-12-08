// Operatore su telefono: registrare una spesa con la foto del giustificativo, dall'inizio alla fine.
// Riproduce le segnalazioni dell'8/12 (operatrice in Madagascar, lingua francese):
//  1. un operatore senza progetti assegnati vedeva l'elenco dei progetti vuoto;
//  2. il ritaglio dei bordi della foto non si riusciva a spostare col dito.
// Telefoni: Pixel 7 (Android) e iPhone 14 (profilo iPhone su Chromium: tocco e dimensioni, non il motore di Safari).
// Uso: npm run db:reset && node tests/e2e/operator-mobile.e2e.mjs
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';
import { startStack, TEST_PASSWORD } from './local-stack.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_PATH ?? '/opt/node-tools/node_modules/playwright');
const DB = process.env.DATABASE_URL ?? 'postgres://tester:tester@localhost:5432/mizana_test';
const APP_PORT = 3317;
const SHOTS = process.env.SHOTS_DIR ?? '/tmp/youcount-opmobile';
fs.mkdirSync(SHOTS, { recursive: true });
const pool = new pg.Pool({ connectionString: DB });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Indian/Antananarivo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const results = [];
async function check(name, fn) {
  try { await fn(); results.push([name, 'ok']); console.log('  ok  ', name); }
  catch (e) { results.push([name, e.message]); console.log('  FAIL', name, '\n       ', e.message.split('\n')[0]); }
}

async function seed() {
  const mk = async (email, role, name, lang) => {
    const id = (await pool.query(`insert into auth.users(email, raw_app_meta_data, raw_user_meta_data) values ($1, $2, $3) returning id`,
      [email, { role }, { full_name: name }])).rows[0].id;
    await pool.query('update profiles set lang = $2 where id = $1', [id, lang]);
    return id;
  };
  // come in produzione prima della correzione: operatrice in francese, «tutti i progetti» spento e nessun progetto assegnato
  const sa = await mk('andrea@test.local', 'super_admin', 'Andrea (prova)', 'it');
  const fara = await mk('fara@test.local', 'operator', 'Faramaminiaina Marie Fleurette', 'fr');
  const vale = await mk('vale@test.local', 'operator', 'Valentina Bifulco', 'it');
  await pool.query('update profiles set all_projects = false where id = any($1)', [[fara, vale]]);
  // una seconda operatrice con un solo progetto assegnato: deve vedere solo quello
  const prj = (await pool.query(`select id from projects where name = 'École Piccolino'`)).rows[0].id;
  await pool.query('insert into project_members(org_id, project_id, user_id) select org_id, $1, $2 from projects where id = $1', [prj, vale]);
  const ym = today.slice(0, 7).split('-').map(Number);
  await pool.query(`insert into fx_rates(org_id, year, month, rate, source) select org_id, $2, $3, 5000, 'prova' from profiles where id = $1
    on conflict do nothing`, [fara, ym[0], ym[1]]);
  return { sa, fara, vale, prj };
}

function startNext(stack) {
  const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: stack.url, NEXT_PUBLIC_SUPABASE_ANON_KEY: stack.anonKey, AI_MOCK: '1' };
  return spawn('npx', ['next', 'dev', '-p', String(APP_PORT)], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
}
async function waitFor(url, ms = 120000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await fetch(url).then((r) => r.status < 500, () => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('app non avviata: ' + url);
}

// trascinamento con il dito (eventi touch veri via CDP, come su un telefono)
async function touchDrag(page, from, to, steps = 12) {
  const cdp = await page.context().newCDPSession(page);
  const tp = (x, y) => [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(from.x, from.y) });
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps, y = from.y + ((to.y - from.y) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(x, y) });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
// posizione a schermo degli angoli del ritaglio
const cornersOnScreen = (page) => page.evaluate(() => {
  const svg = document.querySelector('.scan svg');
  const r = svg.getBoundingClientRect(); const vb = svg.viewBox.baseVal;
  return [...svg.querySelectorAll('circle[data-corner]')].map((c) => ({
    x: r.left + (Number(c.getAttribute('cx')) / vb.width) * r.width,
    y: r.top + (Number(c.getAttribute('cy')) / vb.height) * r.height,
  }));
});

const stack = await startStack();
const U = await seed();
const next = startNext(stack);
const base = `http://localhost:${APP_PORT}`;
const browser = await chromium.launch();
try {
  await waitFor(`${base}/login`);
  await check('Utenti: salvare un operatore senza progetti spuntati gli dà «Tutti i progetti»', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('yc-splash', '1'); } catch {} });
    const p = await ctx.newPage();
    await p.goto(`${base}/login`);
    await p.fill('#email', 'andrea@test.local');
    await p.fill('#password', TEST_PASSWORD);
    await p.click('button[type=submit]');
    await p.waitForURL(`${base}/`, { timeout: 90000 });
    await p.goto(`${base}/admin/utenti`);
    const row = p.locator('details', { hasText: 'Faramaminiaina' }).first();
    await row.locator(':scope > summary').click();
    const form = row.locator('form.u-prj');
    assert.match(await form.innerText(), /li vede tutti/);
    await form.getByRole('button').click();
    await p.waitForLoadState('networkidle');
    const r = (await pool.query('select all_projects from profiles where id = $1', [U.fara])).rows[0];
    assert.equal(r.all_projects, true);
    await ctx.close();
  });
  for (const [phone, dev] of [['Android', devices['Pixel 7']], ['iPhone', devices['iPhone 14']]]) {
    const ctx = await browser.newContext({ ...dev, defaultBrowserType: undefined });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('yc-splash', '1'); } catch {} });
    const p = await ctx.newPage();
    p.on('console', (m) => { if (m.type() === 'error') console.log('       [console]', m.text().slice(0, 200)); });
    p.on('pageerror', (e) => console.log('       [pageerror]', e.message.slice(0, 200)));
    await p.goto(`${base}/login`);
    await p.fill('#email', 'fara@test.local');
    await p.fill('#password', TEST_PASSWORD);
    await p.click('button[type=submit]');
    await p.waitForURL(`${base}/`, { timeout: 90000 });

    await check(`${phone}: operatrice senza progetti assegnati vede l'elenco dei progetti`, async () => {
      await p.goto(`${base}/nuovo`);
      await p.locator('#project').waitFor({ state: 'attached', timeout: 60000 });
      const opts = await p.locator('#project option').allInnerTexts();
      const real = opts.filter((o) => o && !/Choisir|Scegli|—/.test(o));
      assert.ok(real.length >= 2, `progetti nel menu: ${JSON.stringify(opts)}`);
      assert.ok(opts.some((o) => /Frais généraux/.test(o)), 'spese generali in francese');
      assert.ok(opts.some((o) => /Piccolino/.test(o)), 'progetti delle scuole');
    });

    let moved = null;
    await check(`${phone}: il dito sposta gli angoli del ritaglio`, async () => {
      await p.locator('input[type=file]').nth(1).setInputFiles(new URL('./fixtures/scontrino.jpg', import.meta.url).pathname);
      await p.locator('.scan svg circle').first().waitFor({ timeout: 30000 });
      await p.waitForTimeout(300);
      const before = await cornersOnScreen(p);
      assert.equal(before.length, 4);
      // foto, istruzioni e pulsanti stanno nello schermo senza scorrere
      const vh = p.viewportSize().height;
      for (const name of [/^Utiliser$/, /^Retoucher$/]) {
        const b = await p.getByRole('button', { name }).boundingBox();
        assert.ok(b && b.y + b.height <= vh, `pulsante ${name} fuori schermo (${b?.y}+${b?.height} > ${vh})`);
      }
      const sb = await p.locator('.scan svg').boundingBox();
      const ar = await p.evaluate(() => { const v = document.querySelector('.scan svg').viewBox.baseVal; return v.width / v.height; });
      assert.ok(Math.abs(sb.width / sb.height - ar) < 0.02, `foto deformata: ${(sb.width / sb.height).toFixed(3)} invece di ${ar.toFixed(3)}`);
      await p.screenshot({ path: `${SHOTS}/${phone}_crop_before.png` });
      // ogni angolo: tocco un po' fuori dal centro (come fa un dito) e trascino di 30 px verso il centro della foto
      const cx = before.reduce((s, c) => s + c.x, 0) / 4, cy = before.reduce((s, c) => s + c.y, 0) / 4;
      for (let i = 0; i < 4; i++) {
        const c = before[i];
        const dx = Math.sign(cx - c.x) * 30, dy = Math.sign(cy - c.y) * 30;
        await touchDrag(p, { x: c.x + Math.sign(cx - c.x) * 9, y: c.y + Math.sign(cy - c.y) * 9 }, { x: c.x + 9 * Math.sign(cx - c.x) + dx, y: c.y + 9 * Math.sign(cy - c.y) + dy });
      }
      const after = await cornersOnScreen(p);
      await p.screenshot({ path: `${SHOTS}/${phone}_crop_after.png` });
      for (let i = 0; i < 4; i++) {
        const d = Math.hypot(after[i].x - before[i].x, after[i].y - before[i].y);
        assert.ok(d > 25 && d < 60, `angolo ${i + 1} spostato di ${d.toFixed(1)} px (atteso circa 42)`);
      }
      // la pagina non deve scorrere mentre si trascina
      assert.equal(await p.evaluate(() => document.querySelector('.scan').scrollTop || 0) <= 1, true);
      moved = after;
    });

    await check(`${phone}: un angolo non esce dalla foto`, async () => {
      const cs = await cornersOnScreen(p);
      const box = await p.locator('.scan svg').boundingBox();
      await touchDrag(p, cs[0], { x: box.x - 80, y: box.y - 80 });
      const after = await cornersOnScreen(p);
      assert.ok(after[0].x >= box.x - 0.5 && after[0].y >= box.y - 0.5, `angolo fuori: ${JSON.stringify(after[0])} box ${JSON.stringify(box)}`);
    });

    await check(`${phone}: ritaglio confermato, spesa registrata con progetto e giustificativo`, async () => {
      await p.getByRole('button', { name: /^Utiliser$|^Usa$|Utiliser maintenant|Usa subito/ }).first().click();
      await p.locator('.scan').waitFor({ state: 'detached', timeout: 30000 });
      await p.fill('#amount', '45000');
      await p.fill('#desc', `Taxi pour la livraison des cahiers (${phone})`);
      const projectValue = await p.locator('#project option').evaluateAll((os) => os.find((o) => /Piccolino/.test(o.textContent))?.value);
      await p.selectOption('#project', projectValue);
      // codice contabile: ricerca e scelta
      const v = await p.locator('#category option').evaluateAll((os) => os.find((o) => /^203 /.test(o.textContent.trim()))?.value);
      await p.selectOption('#category', v);
      await p.screenshot({ path: `${SHOTS}/${phone}_form.png`, fullPage: true });
      await p.getByRole('button', { name: /Comptabiliser$|Registra$/ }).last().click();
      await p.waitForTimeout(4000);
      await p.screenshot({ path: `${SHOTS}/${phone}_after_click.png` });
      const t0 = Date.now();
      let row;
      while (Date.now() - t0 < 30000) {
        row = (await pool.query(`select m.id, m.project_id, m.status, (select count(*) from movement_documents d where d.movement_id = m.id) docs
          from movements m where description like $1`, [`%(${phone})`])).rows[0];
        if (row && Number(row.docs) >= 1) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      assert.ok(row, 'movimento non arrivato nel database');
      assert.equal(row.project_id, U.prj, 'progetto salvato');
      assert.ok(Number(row.docs) >= 1, 'giustificativo collegato');
      await p.screenshot({ path: `${SHOTS}/${phone}_done.png` });
    });
    await ctx.close();
  }

  // seconda operatrice: un solo progetto assegnato → vede solo quello (più le spese generali? no: solo gli assegnati)
  await check('operatrice con un progetto assegnato: vede solo il suo', async () => {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('yc-splash', '1'); } catch {} });
    const p = await ctx.newPage();
    await p.goto(`${base}/login`);
    await p.fill('#email', 'vale@test.local');
    await p.fill('#password', TEST_PASSWORD);
    await p.click('button[type=submit]');
    await p.waitForURL(`${base}/`, { timeout: 90000 });
    await p.goto(`${base}/nuovo`);
    await p.locator('#project').waitFor({ state: 'attached', timeout: 60000 });
    const opts = (await p.locator('#project option').allInnerTexts()).filter((o) => o && !/Choisir|Scegli|—/.test(o));
    assert.deepEqual(opts.map((o) => o.trim()), ['École Piccolino']);
    await ctx.close();
  });
} finally {
  await browser.close();
  try { process.kill(-next.pid); } catch {}
  await stack.stop?.();
  await pool.end();
}
const bad = results.filter((r) => r[1] !== 'ok');
console.log(`\n${results.length - bad.length}/${results.length} ok`);
process.exit(bad.length ? 1 : 0);
