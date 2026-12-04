// Prima nota (public.cash_journal): saldi iniziali e finali uguali a quelli dei conti, giroconti su due conti,
// bozze escluse, storni con il segno giusto, e l'operatore che vede solo i propri conti anticipo.
// Uso: bash scripts/db_reset_local.sh && node tests/db/cash_journal.test.mjs
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://tester:tester@localhost:5432/mizana_test' });
async function as(uid, text, params) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
    const r = await c.query(text, params);
    await c.query('commit');
    return r.rows;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}
const user = async (email, role, name) => (await pool.query(`insert into auth.users(email, raw_app_meta_data, raw_user_meta_data) values ($1, $2, $3) returning id`,
  [email, { role }, { full_name: name }])).rows[0].id;
const id = async (t, col, v) => (await pool.query(`select id from ${t} where ${col} = $1`, [v])).rows[0].id;
const n = (x) => Math.round(Number(x) * 100) / 100;

const sa = await user('andrea@test.local', 'super_admin', 'Andrea Scialabba');
await pool.query('update profiles set all_projects = true where id = $1', [sa]);
const org = (await pool.query('select org_id from profiles where id = $1', [sa])).rows[0].org_id;
const op = await user('op@test.local', 'operator', 'Chanfy Rakotomalala');
const bi = await id('accounts', 'code', 'Banca Italia'), ci = await id('accounts', 'code', 'Cassa Italia');
const bm = await id('accounts', 'code', 'Banca Missione'), cm = await id('accounts', 'code', 'Cassa Missione');
await pool.query('update accounts set opening_balance = 1000 where id = $1', [bi]);
await pool.query('update accounts set opening_balance = 250000 where id = $1', [cm]);
const prj = await id('projects', 'name', 'École Piccolino');
const save = (p) => as(sa, 'select public.save_movement($1) r', [p]).then((r) => r[0].r);
const base = { status: 'recorded', no_doc_reason: 'prova prima nota', project_id: prj };
const c = async (code) => id('categories', 'code', code);

// prima del periodo (va nel saldo iniziale)
await save({ ...base, client_uuid: randomUUID(), kind: 'income', op_date: '2026-01-10', amount: 500, currency: 'EUR', account_id: bi, category_id: await c('E101'), description: 'Donazione di gennaio' });
await save({ ...base, client_uuid: randomUUID(), kind: 'expense', op_date: '2026-01-20', amount: 50000, currency: 'MGA', fx_rate: 5000, account_id: cm, category_id: await c('203'), description: 'Pranzo gennaio' });
// nel periodo (febbraio)
await save({ ...base, client_uuid: randomUUID(), kind: 'income', op_date: '2026-02-03', amount: 1200, currency: 'EUR', account_id: bi, category_id: await c('E101'), description: 'Donazione di febbraio' });
const exp = await save({ ...base, client_uuid: randomUUID(), kind: 'expense', op_date: '2026-02-05', amount: 75.5, currency: 'EUR', account_id: bi, category_id: await c('901'), description: 'Canone banca' });
await save({ ...base, client_uuid: randomUUID(), kind: 'transfer', op_date: '2026-02-10', amount: 400, currency: 'EUR', fx_rate: 5100, account_id: bi, to_account_id: bm, to_amount: 2040000, description: 'Giroconto verso il Madagascar' });
await save({ ...base, client_uuid: randomUUID(), kind: 'expense', op_date: '2026-02-12', amount: 120000, currency: 'MGA', fx_rate: 5100, account_id: cm, category_id: await c('203'), description: 'Taxi' });
await save({ ...base, status: 'draft', client_uuid: randomUUID(), kind: 'expense', op_date: '2026-02-14', amount: 999, currency: 'EUR', account_id: bi, category_id: await c('901'), description: 'BOZZA da non vedere' });
// storno della spesa del 5/2 (verificata prima)
const expId = typeof exp === 'object' ? exp.id : exp;
const ver = (await pool.query('select version from movements where id = $1', [expId])).rows[0].version;
await as(sa, 'select public.verify_movement($1, $2)', [expId, ver]);
await as(sa, 'select public.reverse_movement($1, $2, $3, $4)', [expId, 'importo sbagliato', randomUUID(), '2026-02-20']);
// dopo il periodo (non deve entrare)
await save({ ...base, client_uuid: randomUUID(), kind: 'income', op_date: '2026-03-02', amount: 300, currency: 'EUR', account_id: bi, category_id: await c('E101'), description: 'Marzo' });

// anticipo dell'operatore
await as(sa, `select public.create_advance_account('Chanfy Rakotomalala', 'MGA', 'MG') r`);
const adv = (await pool.query(`select id from accounts where holder = 'Chanfy Rakotomalala'`)).rows[0].id;
await pool.query(`insert into advance_requests(org_id, account_id, beneficiary_id, amount, currency, purpose, use_date, report_by, requested_by, status)
  values ($1, $2, $3, 200000, 'MGA', 'Materiale', '2026-02-01', '2026-02-28', $3, 'authorized')`, [org, adv, op]);
await save({ ...base, client_uuid: randomUUID(), kind: 'transfer', op_date: '2026-02-15', amount: 200000, to_amount: 200000, currency: 'MGA', fx_rate: 5100, account_id: cm, to_account_id: adv, description: 'Anticipo a Chanfy' });

const J = (uid, from, to, accs = null) => as(uid, 'select * from public.cash_journal($1, $2, $3)', [from, to, accs]);
const bal = async (at) => new Map((await as(sa, 'select account_id, balance from public.account_balances($1)', [at])).map((r) => [r.account_id, n(r.balance)]));

const rows = await J(sa, '2026-02-01', '2026-02-28');
const b0 = await bal('2026-01-31'), b1 = await bal('2026-02-28');
let checks = 0;
for (const accId of new Set(rows.map((r) => r.account_id))) {
  const rs = rows.filter((r) => r.account_id === accId);
  assert.equal(rs[0].row_kind, 'open', 'la prima riga di ogni conto è il saldo iniziale');
  assert.equal(rs.filter((r) => r.row_kind === 'open').length, 1);
  assert.equal(n(rs[0].amount), b0.get(accId) ?? 0, `saldo iniziale del conto ${accId}`);
  const end = n(rs.reduce((s, r) => s + Number(r.amount), 0));
  assert.equal(end, b1.get(accId) ?? 0, `saldo finale del conto ${accId}`);
  const dates = rs.slice(1).map((r) => r.op_date.toISOString?.() ?? String(r.op_date));
  assert.deepEqual(dates, [...dates].sort(), 'righe in ordine di data');
  checks += 3;
}
const biRows = rows.filter((r) => r.account_id === bi && r.row_kind === 'mov');
assert.equal(n(rows.find((r) => r.account_id === bi && r.row_kind === 'open').amount), 1500, 'Banca Italia: 1000 iniziale + 500 di gennaio');
assert.ok(!biRows.some((r) => r.description.includes('BOZZA')), 'bozze escluse');
assert.ok(!biRows.some((r) => r.description === 'Marzo'), 'movimenti dopo il periodo esclusi');
assert.equal(biRows.length, 4, 'Banca Italia: donazione, canone, giroconto, storno');
const rev = biRows.find((r) => r.is_reversal);
assert.ok(rev && n(rev.amount) === 75.5 && n(rev.amount_eur) === 75.5, 'lo storno di una spesa rientra sul conto');
const tr = rows.filter((r) => r.description === 'Giroconto verso il Madagascar');
assert.equal(tr.length, 2, 'il giroconto compare su entrambi i conti');
assert.equal(n(tr.find((r) => r.account_id === bi).amount), -400);
assert.equal(n(tr.find((r) => r.account_id === bm).amount), 2040000);
assert.ok(tr.find((r) => r.account_id === bi).other_it.startsWith('BNI Madagascar'), 'conto di destinazione indicato');
assert.equal(tr.find((r) => r.account_id === bm).currency.trim(), 'MGA', 'valuta del conto, non del movimento');
assert.equal(n(rows.find((r) => r.account_id === cm && r.row_kind === 'open').amount), 200000, 'Cassa Madagascar: 250.000 iniziale – 50.000 di gennaio');
checks += 11;

// un solo conto
const one = await J(sa, '2026-02-01', '2026-02-28', [ci]);
assert.deepEqual([...new Set(one.map((r) => r.account_id))], [ci], 'filtro per conto');
assert.equal(one.length, 1, 'Cassa Italia senza movimenti: solo il saldo iniziale');
// periodo non valido
assert.equal((await J(sa, '2026-03-01', '2026-02-01')).length, 0, 'periodo rovesciato: niente');
// operatore: solo il proprio conto anticipo
const opRows = await J(op, '2026-02-01', '2026-02-28');
assert.deepEqual([...new Set(opRows.map((r) => r.account_id))], [adv], 'operatore: solo il proprio anticipo');
assert.equal(n(opRows.reduce((s, r) => s + Number(r.amount), 0)), 200000);
assert.equal((await J(op, '2026-02-01', '2026-02-28', [bi])).length, 0, 'operatore: le casse dell\'ente no, nemmeno chiedendole');
// sola lettura: tutti i conti
const ro = await user('ro@test.local', 'read_only', 'Revisore');
assert.equal(new Set((await J(ro, '2026-02-01', '2026-02-28')).map((r) => r.account_id)).size, new Set(rows.map((r) => r.account_id)).size);
// anonimo: niente
await assert.rejects(pool.query("set role anon; select * from public.cash_journal('2026-01-01', '2026-12-31')").finally(() => pool.query('reset role')));
checks += 7;
console.log(`cash_journal: ${checks} controlli superati`);
await pool.end();
