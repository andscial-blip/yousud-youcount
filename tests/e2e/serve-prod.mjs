// avvia base dati di prova + app compilata e resta in piedi (per le prove con un altro motore di browser)
import { spawn, execFileSync } from 'node:child_process';
import pg from 'pg';
import { startStack, ANON_KEY } from './local-stack.mjs';
const pool = new pg.Pool({ connectionString: 'postgres://tester:tester@localhost:5432/mizana_test' });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Indian/Antananarivo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const sa = (await pool.query(`insert into auth.users(email, raw_app_meta_data, raw_user_meta_data) values ($1, $2, $3) returning id`, ['andrea@test.local', { role: 'super_admin' }, { full_name: 'Andrea Scialabba' }])).rows[0].id;
await pool.query(`insert into fx_rates(org_id, year, month, rate, source) select org_id, $2, $3, 5055.37, 'prova' from profiles where id = $1`, [sa, Number(today.slice(0, 4)), Number(today.slice(5, 7))]);
await pool.end();
const stack = await startStack();
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: stack.url, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY, NEXT_DIST_DIR: '.next-prod' };
if (!process.env.NOBUILD) execFileSync('npx', ['next', 'build'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
spawn('npx', ['next', 'start', '-p', '3315'], { env, stdio: 'ignore' });
for (let i = 0; i < 120 && !(await fetch('http://localhost:3315/login').then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 500));
console.log('PRONTO');
