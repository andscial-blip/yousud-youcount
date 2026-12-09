import { prjName } from '@/lib/project-theme';
import { orgNow } from '@/lib/today';
import Link from 'next/link';
import { can, requireMe } from '@/lib/session';
import { AutoTranslate } from '@/components/AutoTranslate';
import { date, money, nm, num } from '@/lib/format';
import { ErrorNote, Panel } from '@/components/Page';
import { Viz } from '@/components/Charts';
import { MESI } from '@/lib/viz';
import { DocIndicator, EmptyState, Ico, KindIcon, StatusChip } from '@/components/Ui';
import { SavedFilters } from '@/components/SavedFilters';
import { FilterBar } from '@/components/FilterBar';

export const dynamic = 'force-dynamic';

type Row = {
  id: string; ref: string | null; op_date: string; kind: 'income' | 'expense' | 'transfer'; demo: boolean;
  status: 'draft' | 'recorded' | 'verified'; description: string; amount: string; currency: string; sign: number; amount_eur: string | null;
  reverses_id: string | null; no_doc_reason: string | null; docs: { count: number }[]; reimb_status: 'due' | 'paid' | null; paid_by: string | null;
  account: { name_it: string; name_fr: string } | null; category: { code: string } | null; project: { name: string } | null;
  counterparty: { name: string } | null; method: { name_it: string; name_fr: string | null } | null;
};

const PAGE = 40;   // pagine corte: su telefono 100 schede erano 15.000 px (revisione 14/11)
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const isId = (v: string) => /^[0-9a-f-]{36}$/.test(v);
const KEYS = ['mie', 'da', 'stato', 'q', 'progetto', 'conto', 'dal', 'al', 'codice', 'tipo', 'cp', 'metodo', 'valuta', 'doc', 'demo', 'ord', 'p'] as const;
type SP = Partial<Record<(typeof KEYS)[number] | 'ok' | 'err', string>>;

// Registro dei movimenti: ricerca e filtri combinabili (tutti nell'indirizzo, quindi salvabili e condivisibili),
// totali del filtro in euro, tabella su PC e schede su telefono. «Da verificare» è il filtro stato=recorded.
export default async function Movements({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { supabase, t, lang, me } = await requireMe();
  const L = (it: string, fr: string) => (lang === 'fr' ? fr : it);
  const stato = ['draft', 'recorded', 'verified', 'storni', 'rimborso'].includes(sp.stato ?? '') ? sp.stato! : '';
  const term = (sp.q ?? '').replace(/[%,()*\\]/g, ' ').trim().slice(0, 60);
  const f = {
    prj: isId(sp.progetto ?? '') ? sp.progetto! : '', acc: isId(sp.conto ?? '') ? sp.conto! : '', cat: isId(sp.codice ?? '') ? sp.codice! : '',
    cp: isId(sp.cp ?? '') ? sp.cp! : '', pm: isId(sp.metodo ?? '') ? sp.metodo! : '',
    from: isDate(sp.dal ?? '') ? sp.dal! : '', to: isDate(sp.al ?? '') ? sp.al! : '',
    tipo: ['income', 'expense', 'transfer'].includes(sp.tipo ?? '') ? sp.tipo! : '',
    cur: ['EUR', 'MGA'].includes(sp.valuta ?? '') ? sp.valuta! : '', doc: ['si', 'no', 'manca'].includes(sp.doc ?? '') ? sp.doc! : '',
    demo: ['si', 'no'].includes(sp.demo ?? '') ? sp.demo! : '',
    // «Inserito da» (09/12): sostituisce «solo i miei» (mie=1, tenuto per i vecchi link)
    by: isId(sp.da ?? '') ? sp.da! : '',
  };
  // l'operatore vede per prima cosa i propri movimenti; «Tutti» mostra anche quelli dei progetti assegnati (revisione operatore, 16/11)
  const isOp = me!.role === 'operator';
  // 1/12: l'operatore vede soltanto i movimenti inseriti da lui (scelta del committente); niente più «Tutti»
  const mine = isOp;
  if (!isOp && !f.by && sp.mie === '1') f.by = me!.id;
  const page = Math.max(1, Math.min(1000, Number(sp.p) || 1));
  // ordinamento (8/12): data dell'operazione (predefinito, dalla più recente), numero di registrazione, descrizione, importo in euro
  const ORD = ['data', 'data_su', 'rif', 'rif_giu', 'desc', 'desc_giu', 'importo', 'importo_su'] as const;
  type Ord = (typeof ORD)[number];
  const ord: Ord = (ORD as readonly string[]).includes(sp.ord ?? '') ? (sp.ord as Ord) : 'data';
  const sortQ = <Q,>(q0: Q): Q => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q = q0 as any;
    switch (ord) {
      case 'data_su': return q.order('op_date', { ascending: true }).order('created_at', { ascending: true });
      // ordine di registrazione: recorded_at e poi il numero (il testo MOV-anno-NNN da solo sbaglierebbe oltre 999); le bozze in fondo
      case 'rif': return q.order('recorded_at', { ascending: true, nullsFirst: false }).order('ref', { ascending: true, nullsFirst: false });
      case 'rif_giu': return q.order('recorded_at', { ascending: false, nullsFirst: false }).order('ref', { ascending: false, nullsFirst: false });
      case 'desc': return q.order('description', { ascending: true }).order('op_date', { ascending: false });
      case 'desc_giu': return q.order('description', { ascending: false }).order('op_date', { ascending: false });
      case 'importo': return q.order('amount_eur', { ascending: false, nullsFirst: false }).order('op_date', { ascending: false });
      case 'importo_su': return q.order('amount_eur', { ascending: true, nullsFirst: false }).order('op_date', { ascending: false });
      default: return q.order('op_date', { ascending: false }).order('created_at', { ascending: false });
    }
  };
  // operatore, vista «Tutti» (revisione 20/11): i movimenti delle casse e degli anticipi del Madagascar, più i propri;
  // non i movimenti dei conti bancari e italiani, che vedono responsabili e amministratori
  // operatore: casse del Madagascar, senza i movimenti del personale (stipendi e compensi, codici 1xx) degli altri (N9-1, giro 12)
  const [opAcc, hrCats] = isOp ? await Promise.all([
    supabase.from('accounts').select('id').eq('location', 'MG').neq('kind', 'bank').then((r) => ((r.data ?? []) as { id: string }[]).map((a) => a.id)),
    supabase.from('categories').select('id').like('code', '1%').eq('direction', 'out').then((r) => ((r.data ?? []) as { id: string }[]).map((c) => c.id)),
  ]) : [[] as string[], [] as string[]];
  const revIds = f.doc === 'no' ? ((await supabase.from('movements').select('reverses_id').not('reverses_id', 'is', null).limit(5000)).data ?? []).map((r) => r.reverses_id as string) : [];
  // gli stessi filtri valgono per l'elenco e per i totali
  const apply = <Q,>(q0: Q): Q => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q = q0 as any;
    if (stato === 'storni') q = q.not('reverses_id', 'is', null);
    else if (stato === 'rimborso') q = q.eq('reimb_status', 'due');
    else if (stato === 'draft') q = q.eq('status', 'draft').is('reimb_status', null);   // le spese di tasca propria non sono bozze: stanno in «Da rimborsare»
    else if (stato) q = q.eq('status', stato);
    if (term) q = q.or(`description.ilike.%${term}%,ref.ilike.%${term}%`);
    if (f.prj) q = q.eq('project_id', f.prj);
    if (f.acc) q = q.or(`account_id.eq.${f.acc},to_account_id.eq.${f.acc}`);
    if (f.from) q = q.gte('op_date', f.from);
    if (f.to) q = q.lte('op_date', f.to);
    if (f.cat) q = q.eq('category_id', f.cat);
    if (f.cp) q = q.eq('counterparty_id', f.cp);
    if (f.pm) q = q.eq('payment_method_id', f.pm);
    if (f.tipo) q = q.eq('kind', f.tipo);
    if (f.cur) q = q.eq('currency', f.cur);
    // «senza giustificativo»: storni e movimenti stornati restano fuori (come nel conteggio del cruscotto), salvo che si chiedano proprio gli storni
    if (f.doc === 'no') { q = q.not('no_doc_reason', 'is', null); if (stato !== 'storni') q = q.is('reverses_id', null).not('id', 'in', `(${revIds.join(',') || '00000000-0000-0000-0000-000000000000'})`); }
    if (f.doc === 'si') q = q.is('no_doc_reason', null).neq('kind', 'transfer');
    // «Giustificativo mancante» (08/12): spese senza file allegato, esclusi gli addebiti di banca e piattaforme (campo calcolato doc_missing)
    if (f.doc === 'manca') q = q.eq('doc_missing', true);
    if (f.demo) q = q.eq('demo', f.demo === 'si');
    if (f.by && !isOp) q = q.eq('created_by', f.by);
    if (mine) q = q.eq('created_by', me!.id);
    else if (isOp) q = q.or(`created_by.eq.${me!.id},and(account_id.in.(${opAcc.join(',') || '00000000-0000-0000-0000-000000000000'}),or(to_account_id.is.null,to_account_id.in.(${opAcc.join(',') || '00000000-0000-0000-0000-000000000000'})),or(category_id.is.null,category_id.not.in.(${hrCats.join(',') || '00000000-0000-0000-0000-000000000000'})))`);
    return q as Q;
  };
  const admin = can(me, ['super_admin', 'admin']);
  const [{ data, error, count }, { data: sums }, { data: projects }, { data: accounts }, { data: cats }, { data: cps }, { data: pms }, { count: allCount }, { data: bk }, { count: nRec0 }, { data: users }, { count: demoAll }] = await Promise.all([
    sortQ(apply(supabase.from('movements')
      .select(`id, ref, op_date, kind, status, demo, description, amount, currency, sign, amount_eur, reverses_id, no_doc_reason, reimb_status, paid_by, docs:movement_documents(count), sc:self_certs(signed_at),
             account:accounts!movements_account_id_fkey(name_it, name_fr), category:categories(code), project:projects(name), counterparty:counterparties(name),
             method:payment_methods(name_it, name_fr), tr:movement_translations(source, it, fr)`, { count: 'exact' })))
      .range((page - 1) * PAGE, page * PAGE - 1).returns<Row[]>(),
    // i totali servono solo a chi vede i riquadri contabili: l'operatore non li ha (velocità, N9-1)
    isOp ? Promise.resolve({ data: [] as { kind: string; sign: number; amount_eur: string | null; status: string; op_date: string }[] }) : apply(supabase.from('movements').select('kind, sign, amount_eur, status, op_date')).neq('status', 'draft').neq('kind', 'transfer').limit(20000),
    supabase.from('projects').select('id, name').order('name'),
    // operatore: nei filtri solo i conti che usa (casse e anticipi del Madagascar), non banche italiane né conti tecnici (revisione 20/11)
    supabase.from('accounts').select('id, name_it, name_fr, location, kind, holder').order('sort'),
    supabase.from('categories').select('id, code, name_it, name_fr, direction').eq('active', true).order('code'),
    supabase.from('counterparties').select('id, name').order('name').limit(1000),
    supabase.from('payment_methods').select('id, name_it, name_fr').order('sort'),
    admin ? supabase.from('movements').select('id', { count: 'exact', head: true }) : Promise.resolve({ count: 0 }),
    admin ? supabase.from('settings').select('value').eq('key', 'last_backup').maybeSingle() : Promise.resolve({ data: null }),
    // «da verificare» conta anche i giroconti, come Dashboard e Verifica (i totali di entrate e uscite invece li escludono); in parallelo, non dopo
    apply(supabase.from('movements').select('id', { count: 'exact', head: true })).eq('status', 'recorded'),
    // chi ha inserito i movimenti (filtro «Inserito da»); l'operatore vede comunque solo i propri
    isOp ? Promise.resolve({ data: [] as { id: string; full_name: string | null }[] }) : supabase.from('profiles').select('id, full_name').order('full_name').returns<{ id: string; full_name: string | null }[]>(),
    // il filtro «Dati» (reali/DEMO) compare solo se nel database ci sono movimenti dimostrativi
    isOp ? Promise.resolve({ count: 0 }) : supabase.from('movements').select('id', { count: 'exact', head: true }).eq('demo', true),
  ]);
  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const inc = (sums ?? []).filter((r: { kind: string }) => r.kind === 'income').reduce((a: number, r: { amount_eur: string | null; sign: number }) => a + Number(r.amount_eur ?? 0) * r.sign, 0);
  const out = (sums ?? []).filter((r: { kind: string }) => r.kind === 'expense').reduce((a: number, r: { amount_eur: string | null; sign: number }) => a + Number(r.amount_eur ?? 0) * r.sign, 0);
  // mini grafici dei riquadri: una barra per mese del periodo filtrato (per giorno se il periodo sta in un mese, per anno oltre i 3 anni)
  type SR = { kind: string; sign: number; amount_eur: string | null; status: string; op_date: string };
  const sr = (sums ?? []) as SR[];
  const ds = sr.map((r) => r.op_date).sort();
  const d0 = f.from || ds[0] || '', d1 = f.to || ds[ds.length - 1] || '';
  const span = d0 && d1 ? (Number(d1.slice(0, 4)) - Number(d0.slice(0, 4))) * 12 + Number(d1.slice(5, 7)) - Number(d0.slice(5, 7)) + 1 : 0;
  const mode: 'd' | 'm' | 'y' = span <= 1 ? 'd' : span > 36 ? 'y' : 'm';
  const keys: string[] = [];
  if (d0 && d1 && d0 <= d1) {
    if (mode === 'd') { const n = new Date(Number(d0.slice(0, 4)), Number(d0.slice(5, 7)), 0).getDate(); for (let k = 1; k <= n; k++) keys.push(`${d0.slice(0, 8)}${String(k).padStart(2, '0')}`); }
    else if (mode === 'y') for (let k = Number(d0.slice(0, 4)); k <= Number(d1.slice(0, 4)); k++) keys.push(String(k));
    else for (let k = 0; k < span; k++) { const m0 = Number(d0.slice(0, 4)) * 12 + Number(d0.slice(5, 7)) - 1 + k; keys.push(`${Math.floor(m0 / 12)}-${String((m0 % 12) + 1).padStart(2, '0')}`); }
  }
  const keyOf = (d: string) => (mode === 'd' ? d : mode === 'y' ? d.slice(0, 4) : d.slice(0, 7));
  const kLabel = (k: string) => (mode === 'd' ? `${k.slice(8)}/${k.slice(5, 7)}` : mode === 'y' ? k : `${MESI[lang][Number(k.slice(5, 7)) - 1]!.toLowerCase()} ${k.slice(0, 4)}`);
  const idx = new Map(keys.map((k, i) => [k, i] as const));
  const bIn = keys.map(() => 0), bOut = keys.map(() => 0), bN = keys.map(() => 0);
  let nIn = 0, nOut = 0;
  const nRec = nRec0 ?? 0;
  for (const r of sr) {
    const i = idx.get(keyOf(r.op_date)), v = Number(r.amount_eur ?? 0) * r.sign;
    if (r.kind === 'income') nIn++; else if (r.kind === 'expense') nOut++;
    if (i == null) continue;
    bN[i]!++; if (r.kind === 'income') bIn[i]! += v; else if (r.kind === 'expense') bOut[i]! += v;
  }
  const cur: SP = { mie: '', da: f.by, stato, q: term, progetto: f.prj, conto: f.acc, dal: f.from, al: f.to, codice: f.cat, tipo: f.tipo, cp: f.cp, metodo: f.pm, valuta: f.cur, doc: f.doc, demo: f.demo, ord: ord === 'data' ? '' : ord };
  const qs = (over: SP) => { const u = new URLSearchParams(); for (const [k, x] of Object.entries({ ...cur, p: '', ...over })) if (x) u.set(k, String(x)); return u.toString(); };
  const href = (over: SP) => { const s = qs(over); return s ? `/movimenti?${s}` : '/movimenti'; };
  // intestazione cliccabile: primo clic nel verso naturale, secondo clic nel verso opposto
  const sortTh = (label: string, a: Ord, b: Ord) => {
    const on = ord === a ? '↓' : ord === b ? '↑' : '';
    const next = ord === a ? b : a;
    return <Link className="th-sort" href={href({ ord: next === 'data' ? '' : next })} scroll={false} aria-label={`${L('Ordina per', 'Trier par')} ${label.toLowerCase()}`}>{label}{on && <span aria-hidden="true"> {on}</span>}</Link>;
  };
  const flip = (a: Ord, b: Ord) => (ord === a ? b : a);
  const sortOpts: { k: Ord; label: string; on: boolean }[] = [
    { k: flip('data', 'data_su'), label: `${L('Data', 'Date')}${ord === 'data' ? ' ↓' : ord === 'data_su' ? ' ↑' : ''}`, on: ord === 'data' || ord === 'data_su' },
    { k: flip('rif', 'rif_giu'), label: `${L('N. registrazione', 'N° d\'enregistrement')}${ord === 'rif' ? ' ↑' : ord === 'rif_giu' ? ' ↓' : ''}`, on: ord === 'rif' || ord === 'rif_giu' },
    { k: flip('desc', 'desc_giu'), label: `${L('Descrizione', 'Description')}${ord === 'desc' ? ' A–Z' : ord === 'desc_giu' ? ' Z–A' : ''}`, on: ord === 'desc' || ord === 'desc_giu' },
    { k: flip('importo', 'importo_su'), label: `${L('Importo', 'Montant')}${ord === 'importo' ? ' ↓' : ord === 'importo_su' ? ' ↑' : ''}`, on: ord === 'importo' || ord === 'importo_su' },
  ];
  const active = [f.prj, f.acc, f.from, f.to, f.cat, f.tipo, f.cp, f.pm, f.cur, f.doc, f.demo, f.by].filter(Boolean).length;
  const now = orgNow(), y = now.getFullYear(), mo = now.getMonth();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const periods: [string, string, string][] = [
    [L('Questo mese', 'Ce mois'), iso(new Date(y, mo, 1)), iso(new Date(y, mo + 1, 0))],
    [L('Mese scorso', 'Mois dernier'), iso(new Date(y, mo - 1, 1)), iso(new Date(y, mo, 0))],
    [L('Ultimi 3 mesi', '3 derniers mois'), iso(new Date(y, mo - 2, 1)), iso(new Date(y, mo + 1, 0))],
    [L(`Anno ${y}`, `Année ${y}`), `${y}-01-01`, `${y}-12-31`],
  ];
  const e0 = (v: number) => money(v, 'EUR', lang);
  const net = inc - out;
  const bTip = (title: string, vals: number[], fmt: (v: number) => string) => keys.length > 31 ? title : `${title}\n${keys.map((k, i) => (vals[i] ? `${kLabel(k)}: ${fmt(vals[i]!)}` : '')).filter(Boolean).join('\n')}`;
  const axis = keys.length > 1 ? <div className="vzl"><span>{kLabel(keys[0]!)}</span><span>{kLabel(keys[keys.length - 1]!)}</span></div> : null;
  const expHref = `/api/v1/export/movimenti?anno=${(f.from || f.to || String(y)).slice(0, 4)}${stato && stato !== 'storni' ? `&stato=${stato}` : ''}`;
  // l'esportazione riguarda sempre l'anno intero (scelta del 14/11): il nome del pulsante lo dice
  const expYear = (f.from || f.to || String(y)).slice(0, 4);
  const expLabel = L(`Esporta tutto il ${expYear}`, `Exporter tout ${expYear}`);
  const stati: [string, string][] = [['', L('Tutti', 'Tous')], ['draft', L('Bozze', 'Brouillons')], ['recorded', L('Da verificare', 'À vérifier')], ['verified', L('Verificati', 'Vérifiés')], ['rimborso', L('Da rimborsare', 'À rembourser')], ['storni', L('Storni', 'Extournes')]];
  const demoCount = can(me, ['super_admin', 'admin']) && f.demo === 'si' ? total : 0;

  // descrizione nella lingua di chi legge (traduzione AI); le mancanti si chiedono in sottofondo
  type Tr = { source: string; it: string; fr: string };
  const trOf = (m: Row) => { const x = (m as unknown as { tr?: Tr | Tr[] | null }).tr; return Array.isArray(x) ? x[0] : x ?? undefined; };
  const trBy = new Map((data ?? []).map((m) => [m.id, trOf(m)] as const));
  const desc = (m: { id: string; description: string }) => { const x = trBy.get(m.id); return x && x.source === m.description ? (lang === 'fr' ? x.fr : x.it) : m.description; };
  const missing = (data ?? []).filter((m) => m.description && trBy.get(m.id)?.source !== m.description).map((m) => m.id);
  const bkAt = (bk?.value as { at?: string } | null)?.at ?? null;
  const bkFresh = Boolean(bkAt && Date.now() - Date.parse(bkAt) < 24 * 3600e3);
  return (
    <div className="stack">
      {missing.length > 0 && <AutoTranslate ids={missing} />}
      {sp.ok === 'purged' && <div className="note ok" role="status">{L('Movimento eliminato definitivamente. I suoi dati restano nel registro modifiche.', 'Mouvement supprimé définitivement. Ses données restent dans le journal des modifications.')}</div>}
      {sp.ok === 'purged_all' && <div className="note ok" role="status">{L('Tutti i movimenti sono stati eliminati. I loro dati restano nel registro modifiche e nel backup.', 'Tous les mouvements ont été supprimés. Leurs données restent dans le journal et la sauvegarde.')}</div>}
      {sp.err && <div className="note err" role="alert">{sp.err}</div>}
      {/* riquadri nel disegno di Cairn: riguardano i movimenti filtrati (bozze e giroconti esclusi dai totali), con una barra per mese del periodo */}
      {!isOp && (<div className="kpis dk mvk">
        <div className="kpi">
          <div className="l">{L('Movimenti', 'Mouvements')}</div>
          <div className="v num">{num(total, lang)}</div>
          <Viz.Cols vals={bN} colors={bN.map((v) => (v ? '#9DA6B4' : 'var(--band)'))} tip={bTip(L('Movimenti', 'Mouvements'), bN, (v) => num(v, lang))} />
          {bN.some(Boolean) && axis}
          <div className="s">{nRec > 0 ? <Link href={href({ stato: 'recorded' })} scroll={false}>{nRec === 1 ? L('1 da verificare', '1 à vérifier') : L(`${num(nRec, lang)} da verificare`, `${num(nRec, lang)} à vérifier`)}</Link> : L('niente da verificare', 'rien à vérifier')}</div>
        </div>
        <div className="kpi">
          <div className="l">{L('Entrate', 'Recettes')}</div>
          <div className="v num">{e0(inc)}</div>
          <Viz.Cols vals={bIn} colors={bIn.map((v) => (v ? 'var(--vz-real)' : 'var(--band)'))} tip={bTip(L('Entrate', 'Recettes'), bIn, e0)} />
          {bIn.some(Boolean) && axis}
          <div className="s">{nIn === 1 ? L('1 movimento', '1 mouvement') : L(`${num(nIn, lang)} movimenti`, `${num(nIn, lang)} mouvements`)}</div>
        </div>
        <div className="kpi">
          <div className="l">{L('Uscite', 'Dépenses')}</div>
          <div className="v num">{e0(out)}</div>
          <Viz.Cols vals={bOut} colors={bOut.map((v) => (v ? 'var(--vz-sp)' : 'var(--band)'))} tip={bTip(L('Uscite', 'Dépenses'), bOut, e0)} />
          {bOut.some(Boolean) && axis}
          <div className="s">{nOut === 1 ? L('1 movimento', '1 mouvement') : L(`${num(nOut, lang)} movimenti`, `${num(nOut, lang)} mouvements`)}</div>
        </div>
        <div className="kpi">
          <div className="l">{L('Saldo', 'Solde')}</div>
          <div className={`v num ${net < 0 ? 'neg' : 'pos'}`}>{e0(net)}</div>
          {inc > 0 || out > 0 ? (net >= 0
            ? <><Viz.Stack segs={[{ v: out, c: 'var(--vz-sp)' }, { v: net, c: 'var(--green-soft)' }]} max={Math.max(1, inc)} tip={`${L('Entrate', 'Recettes')}: ${e0(inc)}\n${L('Uscite', 'Dépenses')}: ${e0(out)}\n${L('Saldo', 'Solde')}: ${e0(net)}`} />
              <div className="vzl"><span>{L('uscite', 'dépenses')}</span><span>{L('avanzo', 'excédent')}</span></div></>
            : <><Viz.Stack segs={[{ v: inc, c: 'var(--vz-real)' }, { v: -net, c: 'var(--tax)' }]} max={Math.max(1, out)} tip={`${L('Entrate', 'Recettes')}: ${e0(inc)}\n${L('Uscite', 'Dépenses')}: ${e0(out)}\n${L('Saldo', 'Solde')}: ${e0(net)}`} />
              <div className="vzl"><span>{L('entrate', 'recettes')}</span><span>{L('disavanzo', 'déficit')}</span></div></>) : null}
          <div className="s">{L('entrate meno uscite', 'recettes moins dépenses')}</div>
        </div>
      </div>)}
      <ErrorNote prefix={t('error_load')} error={error} />

      {/* l'operatore: niente riquadri contabili, la lista subito sotto le schede con una riga di riepilogo (revisione operatore, 16/11) */}
      {isOp && <p className="muted mv-oprow">{total === 1 ? L('1 movimento', '1 mouvement') : L(`${num(total, lang)} movimenti`, `${num(total, lang)} mouvements`)}{nRec > 0 && <> · <Link href={href({ stato: 'recorded' })}>{L(`${num(nRec, lang)} da verificare`, `${num(nRec, lang)} à vérifier`)}</Link></>}</p>}

      <Panel>
        <FilterBar action="/movimenti" lang={lang} hidden={{ ord: cur.ord }} search={{ value: term, placeholder: t('search_mov') }}
          after={<a className="btn fb-exp" href={expHref} aria-label={expLabel} title={L('Scarica tutti i movimenti dell’anno: non segue i filtri', 'Télécharge tous les mouvements de l’année : ne suit pas les filtres')}><Ico name="download" /><span>{expLabel}</span></a>}
          active={active + (stato ? 1 : 0)} reset={term || stato || active > 0 ? '/movimenti' : null}
          result={total === 1 ? L('Mostra 1 movimento', 'Afficher 1 mouvement') : L(`Mostra ${num(total, lang)} movimenti`, `Afficher ${num(total, lang)} mouvements`)}
          quick={<>
            {periods.map(([l, a, b]) => <Link key={l} href={href({ dal: a, al: b })} scroll={false} aria-current={f.from === a && f.to === b ? 'true' : undefined}>{l}</Link>)}
            <Link href={href({ stato: 'recorded' })} scroll={false} aria-current={stato === 'recorded' ? 'true' : undefined}>{L('Da verificare', 'À vérifier')}</Link>
            <Link href={href({ doc: 'manca' })} scroll={false} aria-current={f.doc === 'manca' ? 'true' : undefined}>{L('Giustificativo mancante', 'Justificatif manquant')}</Link>
            <Link href={href({ doc: 'no' })} scroll={false} aria-current={f.doc === 'no' ? 'true' : undefined}>{L('Motivo dichiarato', 'Motif déclaré')}</Link>
          </>}>
              <label className="field"><span className="flabel">{L('Stato', 'Statut')}</span>
                <select className="input" name="stato" defaultValue={stato}>{stati.map(([v, l]) => <option key={v} value={v}>{v ? l : t('all')}</option>)}</select></label>
              <label className="field"><span className="flabel">{t('type')}</span>
                <select className="input" name="tipo" defaultValue={f.tipo}><option value="">{t('all')}</option>
                  {(['expense', 'income', 'transfer'] as const).map((k) => <option key={k} value={k}>{t(`k_${k}`)}</option>)}</select></label>
              <label className="field"><span className="flabel">{L('Dal', 'Du')}</span><input className="input" type="date" name="dal" defaultValue={f.from} /></label>
              <label className="field"><span className="flabel">{L('Al', 'Au')}</span><input className="input" type="date" name="al" defaultValue={f.to} /></label>
              <label className="field"><span className="flabel">{L('Codice contabile', 'Code comptable')}</span>
                <select className="input" name="codice" defaultValue={f.cat}><option value="">{t('all')}</option>
                  {(cats ?? []).filter((c) => !isOp || c.direction !== 'income').map((c) => <option key={c.id} value={c.id}>{c.code} · {nm(lang, c)}</option>)}</select></label>
              <label className="field"><span className="flabel">{t('project')}</span>
                <select className="input" name="progetto" defaultValue={f.prj}><option value="">{t('all')}</option>
                  {(projects ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              <label className="field"><span className="flabel">{L('Fornitore o donatore', 'Fournisseur ou donateur')}</span>
                <select className="input" name="cp" defaultValue={f.cp}><option value="">{t('all')}</option>
                  {(cps ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              {!isOp && <label className="field"><span className="flabel">{L('Modalità di pagamento', 'Mode de paiement')}</span>
                <select className="input" name="metodo" defaultValue={f.pm}><option value="">{t('all')}</option>
                  {(pms ?? []).map((x) => <option key={x.id} value={x.id}>{nm(lang, x)}</option>)}</select></label>}
              <label className="field"><span className="flabel">{L('Conto o cassa', 'Compte ou caisse')}</span>
                <select className="input" name="conto" defaultValue={f.acc}><option value="">{t('all')}</option>
                  {(accounts ?? []).filter((x) => !isOp || (x.location === 'MG' && x.kind !== 'bank' && (x.kind !== 'advance' || (x.holder ?? '').trim().toLowerCase() === (me!.full_name ?? '').trim().toLowerCase()))).map((x) => <option key={x.id} value={x.id}>{nm(lang, x)}</option>)}</select></label>
              <label className="field"><span className="flabel">{L('Valuta', 'Devise')}</span>
                <select className="input" name="valuta" defaultValue={f.cur}><option value="">{t('all')}</option><option>EUR</option><option>MGA</option></select></label>
              <label className="field"><span className="flabel">{t('f_doc')}</span>
                <select className="input" name="doc" defaultValue={f.doc}><option value="">{t('all')}</option>
                  <option value="si">{L('Con giustificativo', 'Avec justificatif')}</option><option value="no">{L('Senza giustificativo (motivo indicato)', 'Sans justificatif (motif indiqué)')}</option>
                  <option value="manca">{L('Giustificativo mancante (spese ed entrate senza documento, esclusi addebiti di banca)', 'Justificatif manquant (dépenses et recettes sans document, hors frais bancaires)')}</option></select></label>
              {!isOp && <label className="field"><span className="flabel">{L('Inserito da', 'Saisi par')}</span>
                <select className="input" name="da" defaultValue={f.by}><option value="">{t('all')}</option>
                  {(users ?? []).map((u) => <option key={u.id} value={u.id}>{u.full_name || L('(senza nome)', '(sans nom)')}{u.id === me!.id ? L(' · io', ' · moi') : ''}</option>)}</select></label>}
              {!isOp && ((demoAll ?? 0) > 0 || f.demo) && <label className="field"><span className="flabel">{L('Dati', 'Données')}</span>
                <select className="input" name="demo" defaultValue={f.demo}><option value="">{L('Reali e dimostrativi', 'Réelles et de démonstration')}</option>
                  <option value="no">{L('Solo reali', 'Seulement réelles')}</option><option value="si">{L('Solo dimostrativi (DEMO)', 'Seulement DEMO')}</option></select></label>}
        </FilterBar>
        <SavedFilters current={qs({})} lang={lang} />
        {demoCount > 0 && <div className="note" style={{ margin: '0 18px 14px' }}>{L(`Stai vedendo ${demoCount} movimenti dimostrativi. Per eliminarli tutti, con conferma del numero, vai a `, `Vous voyez ${demoCount} mouvements de démonstration. Pour tous les supprimer, avec confirmation du nombre, allez à `)}
          <Link href="/admin/dati#demo">{L('Impostazioni › Dati e sicurezza', 'Paramètres › Données et sécurité')}</Link>.</div>}
        {(data ?? []).length === 0 && (term || stato || active > 0 || page > 1) ? <p className="panel-b muted" style={{ margin: 0 }}>{t('empty_search')}</p>
          : (data ?? []).length === 0 ? <EmptyState title={t('empty_mov')} text={t('empty_mov_t')} badge="plus"
            action={<Link className="btn primary" href="/nuovo"><Ico name="plus" />{t('nav_new_long').replace('+ ', '')}</Link>} /> : <>
          <div className="mv-sort">
            <span className="muted small">{L('Ordina per', 'Trier par')}</span>
            <nav className="segs" aria-label={L('Ordina per', 'Trier par')}>
              {sortOpts.map((o) => <Link key={o.k} href={href({ ord: o.k === 'data' ? '' : o.k })} aria-current={o.on ? 'page' : undefined} scroll={false}>{o.label}</Link>)}
            </nav>
          </div>
          <div className="mv-tw"><table className="t keep mv-table">
            <thead>
              <tr><th style={{ width: 36 }}><span className="sr-only">{t('type')}</span></th><th>{sortTh(t('date'), 'data', 'data_su')}</th><th>{sortTh(t('description'), 'desc', 'desc_giu')}</th><th>{t('code')}</th>
                <th>{t('project')} · {t('account')}</th><th className="r">{sortTh(t('amount'), 'importo', 'importo_su')}</th><th style={{ width: 32 }}><span className="sr-only">{t('f_doc')}</span></th><th>{t('status')}</th></tr>
            </thead>
            <tbody>
              {data!.map((m) => {
                const signed = Number(m.amount) * m.sign * (m.kind === 'income' ? 1 : -1);
                return (
                  <tr key={m.id}>
                    <td><KindIcon kind={m.kind} label={t(`k_${m.kind}`)} faded={Boolean(m.reverses_id)} /></td>
                    <td className="num nw">{date(m.op_date)}<div className="muted small">{m.ref ?? (m.reimb_status === 'due' ? L('da rimborsare', 'à rembourser') : L('bozza', 'brouillon'))}</div></td>
                    <td className="mv-d"><Link className="rowlink" href={`/movimenti/${m.id}`}>{desc(m) || t(`k_${m.kind}`)}</Link>
                      {m.demo && <span className="chip demo tiny">DEMO</span>}{m.reverses_id && <span className="chip tiny">{t('reversal')}</span>}
                      {m.reimb_status === 'due' && <span className="chip ichip pend tiny"><Ico name="wallet" size={14} />{t('reimb_due_chip')}{m.paid_by ? ` · ${m.paid_by}` : ''}</span>}
                      {(m.counterparty || m.method) && <div className="muted small">{[m.counterparty?.name, m.method ? nm(lang, m.method) : null].filter(Boolean).join(' · ')}</div>}</td>
                    <td className="muted nw">{m.kind === 'transfer' ? <span title={L('Giroconto: soldi spostati tra conti dell\'associazione, né costo né ricavo, quindi senza codice contabile', 'Virement interne : argent déplacé entre comptes de l\'association, ni charge ni produit, donc sans code comptable')}>GC</span> : (m.category?.code ?? '–')}</td>
                    <td>{m.project?.name ? prjName(m.project.name, lang) : '–'}<div className="muted small">{nm(lang, m.account)}</div></td>
                    <td className={`r num nw ${m.kind === 'income' ? 'amt-in' : m.kind === 'transfer' ? 'amt-tr' : ''}`}>
                      {/* regola unica a ogni larghezza: euro in evidenza con il segno, valuta originale sotto in piccolo */}
                      {(() => { const eur = m.currency !== 'EUR' && m.amount_eur ? Number(m.amount_eur) * m.sign * (m.kind === 'income' ? 1 : -1) : null;
                        const orig = m.kind === 'transfer' ? money(m.amount, m.currency, lang) : `${signed > 0 ? '+' : ''}${money(signed, m.currency, lang)}`;
                        return <span className="two"><b>{eur != null ? `${eur > 0 ? '+' : ''}${money(m.kind === 'transfer' ? Math.abs(eur) : eur, 'EUR', lang)}` : orig}</b>{eur != null && <small>{orig}</small>}</span>; })()}</td>
                    <td>{<DocIndicator count={m.docs?.[0]?.count ?? 0} noDocReason={m.no_doc_reason}
                      labels={{ has: t('doc_has'), missing: t('doc_missing'), none: t('doc_none'), unsigned: L('Autocertificazione da firmare', 'Attestation à signer') }}
                      unsignedSelfCert={(() => { const sc = (m as unknown as { sc?: { signed_at: string | null } | { signed_at: string | null }[] | null }).sc; const o = Array.isArray(sc) ? sc[0] : sc; return !!o && !o.signed_at; })()} />}</td>
                    <td>{m.reimb_status === 'due' ? <span className="chip ichip pend"><Ico name="wallet" size={14} />{L('Da rimborsare', 'À rembourser')}</span> : <StatusChip s={m.status} label={t(`st_${m.status}`)} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
          {/* telefono: schede leggibili, non una tabella compressa */}
          <ul className="mv-cards">
            {data!.map((m) => {
              const signed = Number(m.amount) * m.sign * (m.kind === 'income' ? 1 : -1);
              const eur = m.currency !== 'EUR' && m.amount_eur ? Number(m.amount_eur) * m.sign * (m.kind === 'income' ? 1 : -1) : null;
              return (
                <li key={m.id}><Link href={`/movimenti/${m.id}`}>
                  <KindIcon kind={m.kind} label={t(`k_${m.kind}`)} faded={Boolean(m.reverses_id)} />
                  <div className="mc-m"><b className="mc-t">{desc(m) || t(`k_${m.kind}`)}</b>
                    <span className="mc-s">{[date(m.op_date), m.kind === 'transfer' ? 'GC' : m.category?.code, m.project?.name ? prjName(m.project.name, lang) : null].filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}</span>
                    <span className="mc-c">{m.reimb_status === 'due' ? <span className="chip ichip pend"><Ico name="wallet" size={14} />{L('Da rimborsare', 'À rembourser')}</span> : <StatusChip s={m.status} label={t(`st_${m.status}`)} />}{m.demo && <span className="chip demo tiny">DEMO</span>}
                      {!m.docs?.[0]?.count && m.no_doc_reason && <span className="chip tiny">{L('motivo dichiarato', 'motif déclaré')}</span>}</span></div>
                  <span className={`mc-a two num ${m.kind === 'income' ? 'amt-in' : m.kind === 'transfer' ? 'amt-tr' : ''}`}>
                    <b>{eur != null ? (m.kind === 'transfer' ? money(Math.abs(eur), 'EUR', lang) : `${eur > 0 ? '+' : ''}${money(eur, 'EUR', lang)}`) : m.kind === 'transfer' ? money(m.amount, m.currency, lang) : `${signed > 0 ? '+' : ''}${money(signed, m.currency, lang)}`}</b>
                    {eur != null && <small>{m.kind === 'transfer' ? money(Number(m.amount), m.currency, lang) : `${signed > 0 ? '+' : ''}${money(signed, m.currency, lang)}`}</small>}   {/* H18: stesso segno in euro e in valuta */}</span>
                </Link></li>
              );
            })}
          </ul>
        </>}
        {pages > 1 && (
          <nav className="pager panel-f" aria-label={t('f_pages')}>
            {page > 1 ? <Link className="btn" href={href({ p: String(page - 1) })} rel="prev">← {t('f_prev')}</Link> : <span />}
            <span className="muted num">{page} / {pages}</span>
            {page < pages ? <Link className="btn" href={href({ p: String(page + 1) })} rel="next">{t('f_next')} →</Link> : <span />}
          </nav>
        )}
      </Panel>
    </div>
  );
}
