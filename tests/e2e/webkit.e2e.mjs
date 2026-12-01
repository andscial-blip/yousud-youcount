// Prove con WebKit (il motore di Safari su iPhone, qui nella versione WebKitGTK per Linux), finestra 390×844, sulla build di produzione.
// Non è un iPhone vero: stesso motore di pagina e JavaScript, ma niente tocco, fotocamera, tastiera né installazione sulla Home.
// Servono (non sono nel package.json): apt install webkit2gtk-driver xvfb; npm i selenium-webdriver pg in una cartella a parte.
// Uso: bash scripts/db_reset_local.sh && TEST_PASSWORD=prova-locale node tests/e2e/webkit.e2e.mjs
import { spawn, execSync } from 'node:child_process';
import { Builder, By, until, Key } from 'selenium-webdriver';
import pg from 'pg';
const base = 'http://localhost:3315';
const PW = process.env.TEST_PASSWORD;
const pool = new pg.Pool({ connectionString: 'postgres://tester:tester@localhost:5432/mizana_test' });
const srv = spawn('node', ['tests/e2e/serve-prod.mjs'], { cwd: '/home/claude/mizana', detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => srv.stdout.on('data', (d) => { if (String(d).includes('PRONTO')) res(); }));
const drv = spawn('xvfb-run', ['-a', '-s', '-screen 0 1280x1024x24', 'WebKitWebDriver', '-p', '4444'], { detached: true, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const d = await new Builder().usingServer('http://localhost:4444').withCapabilities({ browserName: 'MiniBrowser',
  'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } }).build();
await d.manage().window().setRect({ width: 390, height: 844, x: 0, y: 0 });
let n = 0, ok = 0, ko = 0;
const fs = await import('node:fs');
const shot = async (name) => fs.writeFileSync(`/tmp/rep/wk/${String(++n).padStart(2, '0')}-${name}.png`, await d.takeScreenshot(), 'base64');
const $ = (css, ms = 15000) => d.wait(until.elementLocated(By.css(css)), ms);
const byText = (tag, re, ms = 15000) => d.wait(async () => { for (const e of await d.findElements(By.css(tag))) { try { if (re.test(await e.getText()) && await e.isDisplayed()) return e; } catch {} } return null; }, ms, `testo ${re} in ${tag}`);
const center = async (e) => { await d.executeScript('arguments[0].scrollIntoView({block:"center"})', e); await d.sleep(150); return e; };
const fill = async (css, v) => { const e = await center(await $(css)); await e.clear(); await e.sendKeys(v); };
const sel = async (css, fn) => d.executeScript(`const s=document.querySelector(arguments[0]);const o=[...s.options];const i=(${fn})(o);s.selectedIndex=i;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));return o[i].textContent`, css);
const ready = async () => { await d.wait(async () => !(await d.findElements(By.css('main .sk'))).length, 20000, 'scheletro'); await d.sleep(500); };
const _get = d.get.bind(d); d.get = async (u) => { await _get(u); await ready(); };
const urlHas = async (re, ms = 20000) => { await d.wait(async () => re.test(await d.getCurrentUrl()), ms, `URL ${re}`); await ready(); };
const step = async (name, fn) => { const t = Date.now(); try { await fn(); ok++; console.log('ok  ', name, `(${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { ko++; console.log('FAIL', name, '\n    ', (String(e.message) || String(e.name) || String(e)).split('\n').slice(0, 3).join(' | ') + ' @ ' + String(e.stack || '').split('\n').filter((l) => l.includes('wk-flow')).slice(0, 2).join(' ')); await shot('FAIL').catch(() => {}); console.log('     url:', await d.getCurrentUrl().catch(() => '?')); console.log('     testo:', (await d.executeScript('return (document.querySelector("main")||document.body).innerText.slice(0,300)').catch(() => '')).replace(/\n/g, ' | ')); } };
try {
  console.log('motore:', await d.executeScript('return navigator.userAgent'));
  await step('accesso', async () => { await d.get(base + '/login'); await fill('#email', 'andrea@test.local'); await fill('#password', PW); await (await $('button[type=submit]')).click(); await d.wait(async () => (await d.getCurrentUrl()) === base + '/', 20000); await $('a.bplus'); await shot('home'); });
  await step('service worker attivo e pagine salvate per l’uso senza rete', async () => {
    const r = await d.executeAsyncScript(`const cb=arguments[arguments.length-1];(async()=>{if(!('serviceWorker' in navigator))return cb('nessun service worker');await navigator.serviceWorker.ready;for(let i=0;i<80;i++){if(await caches.match('/nuovo')&&await caches.match('/sincronizzazione'))return cb('ok');await new Promise(r=>setTimeout(r,500))}cb('copie mancanti')})()`);
    if (r !== 'ok') throw new Error(r);
  });
  await step('nuova spesa con foto: tocco +, compilo, foto, Usa, Registra → scheda del movimento', async () => {
    await (await $('a.bplus')).click(); await $('#amount'); await d.sleep(600);
    await fill('#amount', '45000'); await fill('#desc', 'PROVA webkit con foto');
    console.log('     conto:', await sel('#account', "o=>o.findIndex(x=>/Cassa Madagascar/.test(x.textContent))"));
    await sel('#category', 'o=>1'); await sel('#project', 'o=>1');
    const inputs = await d.findElements(By.css('input[type=file]')); await inputs[inputs.length > 1 ? 1 : 0].sendKeys('/home/claude/mizana/tests/e2e/fixtures/scontrino.jpg');
    const use = await byText('button', /^Usa/, 20000); await shot('editor-foto'); await use.click();
    await d.sleep(1500); await shot('dopo-foto');
    await (await center(await byText('button', /^Registra$/))).click();
    await d.wait(async () => /\/movimenti\/[0-9a-f-]{36}/.test(await d.getCurrentUrl()) || /Registrato|Salvato sul telefono/.test(await d.executeScript('return document.body.innerText')), 25000, 'conferma della registrazione');
    await d.sleep(1500); await shot('registrato');
    let row; for (let i = 0; i < 40; i++) { row = (await pool.query(`select m.ref, (select count(*)::int from movement_documents md where md.movement_id=m.id) docs, (select count(*)::int from movement_documents md join documents dd on dd.id=md.document_id where md.movement_id=m.id and dd.pdf_path is not null) pdf from movements m where description='PROVA webkit con foto'`)).rows[0]; if (row?.pdf) break; await d.sleep(500); }
    console.log('     nel database:', JSON.stringify(row)); if (!row || row.docs !== 1 || row.pdf !== 1) throw new Error('movimento, giustificativo o PDF mancanti');
  });
  await step('documento emesso: quietanza, Salva la bozza, Emetti, PDF', async () => {
    await d.get(base + '/documenti-emessi/nuovo?tipo=QUI'); await fill('#df-party_name', 'Mario Rossi'); await fill('#df-amount', '120'); await fill('#df-desc', 'Prova');
    const t0 = Date.now(); await (await center(await byText('button', /Salva la bozza/))).click(); await urlHas(/ok=saved/, 45000); console.log('     bozza in', Date.now() - t0, 'ms');
    await (await center(await $('#emetti > summary'))).click(); await d.sleep(300); const t1 = Date.now(); await (await center(await byText('button', /Conferma: emetti/))).click(); await urlHas(/ok=issued/, 45000); console.log('     emesso in', Date.now() - t1, 'ms');
    await byText('a', /Scarica il PDF/); await shot('emesso');
    const r = (await pool.query(`select number, status, document_id is not null doc from issued_docs order by created_at desc limit 1`)).rows[0]; console.log('     nel database:', JSON.stringify(r)); if (r.status !== 'issued' || !r.doc) throw new Error('non emesso');
  });
  await step('sei salvataggi di bozza di fila: ognuno cambia pagina entro 3 secondi', async () => {
    const slow = [];
    for (let i = 0; i < 6; i++) { await d.get(base + '/documenti-emessi/nuovo?tipo=QUI'); await fill('#df-party_name', 'Prova ' + i); await fill('#df-amount', '10'); await fill('#df-desc', 'Prova');
      const t0 = Date.now(); await (await center(await byText('button', /Salva la bozza/))).click(); await urlHas(/ok=saved/, 45000); if (Date.now() - t0 > 3000) slow.push(Date.now() - t0); }
    if (slow.length) throw new Error('lenti: ' + slow.join(', ') + ' ms');
  });
  await step('giro delle schede dalla barra in basso: Movimenti, Conti, Altro, Dashboard', async () => {
    await d.get(base + '/');
    for (const h of ['/movimenti', '/conti', '/']) { const a = await d.wait(async () => { for (const e of await d.findElements(By.css(`nav a[href="${h}"]`))) if (await e.isDisplayed()) return e; return null; }, 10000, 'voce ' + h); await a.click(); await d.wait(async () => new URL(await d.getCurrentUrl()).pathname === h, 15000, 'pagina ' + h); await d.wait(async () => !(await d.findElements(By.css('main .sk'))).length, 15000); }
    await shot('giro');
  });
  await step('RETE MORTA con dispositivo «in linea»: apro l’app, +, compilo, foto, Registra; al ritorno arriva al server', async () => {
    process.kill(-srv.pid, 'SIGSTOP');
    const t0 = Date.now(); await _get(base + '/'); await d.sleep(800); await (await $('a.bplus', 30000)).click(); await $('#amount', 30000); console.log('     modulo aperto in', Date.now() - t0, 'ms'); await d.sleep(1500);
    await fill('#amount', '31000'); await fill('#desc', 'PROVA webkit rete morta');
    await sel('#account', "o=>o.findIndex(x=>/Cassa Madagascar/.test(x.textContent))"); await sel('#category', 'o=>1'); await sel('#project', 'o=>1');
    const inputs = await d.findElements(By.css('input[type=file]')); await inputs[inputs.length > 1 ? 1 : 0].sendKeys('/home/claude/mizana/tests/e2e/fixtures/scontrino.jpg');
    await (await byText('button', /^Usa/, 20000)).click(); await d.sleep(1200);
    const t1 = Date.now(); await (await center(await byText('button', /^Registra$/))).click();
    await d.wait(async () => /Salvato sul telefono|l'invio si completa da solo/.test(await d.executeScript('return document.body.innerText')), 15000, 'conferma'); console.log('     conferma in', Date.now() - t1, 'ms'); await shot('rete-morta-conferma');
    process.kill(-srv.pid, 'SIGCONT'); await d.executeScript("window.dispatchEvent(new Event('online'))");
    let c = 0; for (let i = 0; i < 90 && c !== 1; i++) { c = (await pool.query(`select count(*)::int n from movements where description='PROVA webkit rete morta'`)).rows[0].n; if (c !== 1) await d.sleep(500); }
    if (c !== 1) throw new Error('non arrivato al server');
  });
} finally { try { process.kill(-srv.pid, 'SIGCONT'); } catch {} console.log(`\n${ok} superati, ${ko} falliti`); await d.quit().catch(() => {}); try { process.kill(-drv.pid); } catch {} try { process.kill(-srv.pid); } catch {} await pool.end(); process.exit(0); }
