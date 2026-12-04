import type { Key } from './i18n';
import type { Role } from './session';

// stessi insiemi di session.ts (qui ripetuti: questo file si usa anche nel browser)
const ADMIN: Role[] = ['super_admin', 'admin'];
const STAFF: Role[] = ['super_admin', 'admin', 'responsabile', 'read_only'];
const RESP: Role[] = ['super_admin', 'admin', 'responsabile'];

// Architettura come Cairn: sette sezioni nel menu laterale, ognuna con le sue sotto-schede sotto il titolo.
// Gli indirizzi restano quelli di prima (segnalibri, link nei documenti e nelle email continuano a funzionare).
// I permessi veri li applica il database: qui si nasconde solo ciò che un ruolo non potrebbe comunque usare.

// noOp: nascosto all'operatore (1/12, scelta del committente: sul campo vede solo le proprie spese e i propri contanti)
export type Sub = { href: string; key: Key; roles?: Role[]; noOp?: boolean };
export type Section = { id: string; key: Key; hint: Key; ic: string; roles?: Role[]; noOp?: boolean; subs: Sub[]; also?: string[] };

export const SECTIONS: Section[] = [
  { id: 'home', key: 'nav_dashboard', hint: 'hint_home', ic: 'home', subs: [
    { href: '/', key: 'sub_overview' }, { href: '/scadenze', key: 'nav_deadlines', noOp: true }] },
  // «Da verificare» è una scheda di Movimenti per chi verifica (revisione 14/11): la pagina di lavoro ha un posto nel menu
  { id: 'mov', key: 'nav_movements', hint: 'hint_mov', ic: 'list', also: ['/nuovo'], subs: [
    { href: '/movimenti', key: 'sub_register' }, { href: '/verifica', key: 'nav_verify', roles: RESP }, { href: '/rimborsi', key: 'nav_reimb' }, { href: '/controparti', key: 'sub_parties', noOp: true }] },
  { id: 'cassa', key: 'nav_accounts', hint: 'hint_cassa', ic: 'bank', subs: [
    { href: '/conti', key: 'sub_balances', noOp: true }, { href: '/prima-nota', key: 'sub_journal' }, { href: '/anticipi', key: 'nav_advances' },
    { href: '/riconciliazione', key: 'sub_rec', roles: STAFF }, { href: '/cambi', key: 'sub_fx', noOp: true }] },
  // Preventivo in due schede (12/11): le righe con riquadri e grafici, e il riepilogo; il confronto con il consuntivo è in Analisi
  { id: 'bud', key: 'nav_budget', hint: 'hint_bud', ic: 'wallet', roles: STAFF, subs: [
    { href: '/preventivo', key: 'sub_budget_lines' }, { href: '/preventivo/riepilogo', key: 'sub_budget_sum' }] },
  { id: 'prj', key: 'nav_projects', hint: 'hint_prj', ic: 'brief', noOp: true, subs: [
    { href: '/progetti', key: 'nav_projects' }, { href: '/finanziamenti', key: 'nav_grants' }] },
  { id: 'anal', key: 'nav_analysis', hint: 'hint_anal', ic: 'chart', roles: STAFF, subs: [
    { href: '/analisi', key: 'sub_charts' }, { href: '/report', key: 'nav_reports' }, { href: '/chiedi', key: 'nav_ask' }] },
  // Documenti in tre sottoschede (scelta 7B): rendiconti (prospetto aggiornato e versioni approvate), emessi, giustificativi
  { id: 'docs', key: 'nav_documents', hint: 'hint_docs', ic: 'receipt', subs: [
    { href: '/rendiconto', key: 'sub_statements', roles: STAFF }, { href: '/documenti-emessi', key: 'sub_issued' }, { href: '/documenti', key: 'sub_receipts' }] },
  { id: 'guide', key: 'nav_guide', hint: 'hint_guide', ic: 'info', subs: [{ href: '/guida', key: 'nav_guide' }] },
  { id: 'set', key: 'nav_settings', hint: 'hint_set', ic: 'gear', also: ['/altro'], subs: [
    { href: '/account', key: 'nav_account' },
    { href: '/admin/utenti', key: 'sub_users', roles: ADMIN }, { href: '/admin/conti', key: 'nav_admin_accounts', roles: ADMIN },
    { href: '/admin/piano-conti', key: 'nav_chart', roles: ADMIN },
    { href: '/admin/progetti', key: 'sub_cost_centres', roles: ADMIN }, { href: '/admin/periodi', key: 'nav_periods', roles: ADMIN },
    { href: '/admin/impostazioni', key: 'sub_org', roles: ADMIN }, { href: '/admin/dati', key: 'sub_data', roles: ADMIN }, { href: '/admin/registro', key: 'nav_audit', roles: ADMIN },
    { href: '/sincronizzazione', key: 'nav_sync' }] },
];

const OP_HINT: Record<string, Key> = { home: 'hint_home_op', mov: 'hint_mov_op', cassa: 'hint_cassa_op', docs: 'hint_docs_op' };
const can = (roles: Role[] | undefined, role: Role | undefined) => !roles || (!!role && roles.includes(role));

// Sezioni e sotto-schede visibili per un ruolo (una sezione senza schede visibili sparisce).
export function navFor(role: Role | undefined): Section[] {
  const op = role === 'operator';
  return SECTIONS.filter((s) => can(s.roles, role) && !(op && s.noOp))
    .map((s) => ({ ...s, subs: s.subs.filter((x) => can(x.roles, role) && !(op && x.noOp)) }))
    // chi non amministra vede in «Impostazioni» solo il proprio account: il sottotitolo lo dice (revisione operatore, 16/11)
    .map((s) => (s.id === 'set' && !can(ADMIN, role) ? { ...s, hint: 'hint_set_me' as Key } : s))
    // operatore: i sottotitoli del menu nominano solo ciò che vede (1/12)
    .map((s) => (op && OP_HINT[s.id] ? { ...s, hint: OP_HINT[s.id]! } : s))
    .filter((s) => s.subs.length > 0);
}

// Sezione e sotto-scheda di un indirizzo: la scheda più specifica che lo contiene (es. /movimenti/123 → Registro).
export function locate(secs: Section[], path: string): { sec: Section | null; sub: Sub | null } {
  let best: { sec: Section; sub: Sub | null; len: number } | null = null;
  for (const sec of secs) {
    for (const sub of sec.subs) {
      const hit = sub.href === '/' ? path === '/' : path === sub.href || path.startsWith(sub.href + '/');
      if (hit && (!best || sub.href.length > best.len)) best = { sec, sub, len: sub.href.length };
    }
    for (const a of sec.also ?? []) if ((path === a || path.startsWith(a + '/')) && !best) best = { sec, sub: null, len: a.length };
  }
  return best ? { sec: best.sec, sub: best.sub } : { sec: null, sub: null };
}

// Pagine in cui l'anno nell'intestazione cambia ciò che si vede (parametro ?anno=).
export const YEAR_PATHS = ['/', '/chiedi', '/progetti', '/analisi', '/rendiconto', '/report', '/preventivo', '/preventivo/riepilogo', '/documenti-emessi', '/cambi', '/prima-nota'];

// Indirizzi che sono una sotto-scheda: lì il titolo è già nell'intestazione e la pagina non lo ripete.
export const SUB_HREFS = SECTIONS.flatMap((s) => s.subs.map((x) => x.href));

// Pagine che l'operatore non apre nemmeno scrivendo l'indirizzo (saldi delle casse, spese e dati dell'ente).
export const OP_HIDDEN = ['/conti', '/scadenze', '/controparti', '/cambi', '/progetti', '/finanziamenti'];
