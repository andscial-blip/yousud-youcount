import 'server-only';

// Prima nota di cassa e banca (4/12/2026, richiesta di Andrea): per ogni conto il saldo all'inizio del periodo,
// ogni movimento registrato o verificato in ordine di data con entrate, uscite e saldo progressivo, i totali e il saldo finale.
// Un solo calcolo per la pagina, l'Excel e il PDF: i tre mostrano sempre gli stessi numeri.

type Sb = { rpc: (fn: string, args: Record<string, unknown>) => any; from: (t: string) => any };   // eslint-disable-line @typescript-eslint/no-explicit-any

export type PnLine = {
  n: number; id: string; date: string; ref: string; description: string; reversal: boolean;
  code: string; voce: string; project: string; party: string; docs: string; noDoc: string | null; docCount: number;
  inflow: number; outflow: number; balance: number; eur: number | null; fx: number | null; status: 'recorded' | 'verified'; transfer: boolean;
};
export type PnAccount = {
  id: string; name: string; kind: string; location: string; currency: string; active: boolean;
  opening: number; inflow: number; outflow: number; closing: number; closingEur: number | null;
  lines: PnLine[]; unverified: number;
};
export type PnPeriod = { from: string; to: string; year: number; month: number | null; label: string };
export type PnData = { period: PnPeriod; accounts: PnAccount[]; fx: { rate: number; label: string } | null; generated: string };

const MONTHS = {
  it: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
};
export const monthName = (m: number, lang: 'it' | 'fr') => MONTHS[lang][m - 1] ?? '';
const r2 = (v: number) => Math.round(v * 100) / 100;
const ymd = (d: unknown) => (typeof d === 'string' ? d.slice(0, 10) : d instanceof Date ? d.toISOString().slice(0, 10) : '');
const dmy = (d: string) => d.split('-').reverse().join('/');

export function pnPeriod(year: number, month: number | null, lang: 'it' | 'fr'): PnPeriod {
  const y = Number.isInteger(year) && year > 2000 && year < 2100 ? year : new Date().getFullYear();
  const m = month && month >= 1 && month <= 12 ? month : null;
  const last = m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 31;
  const from = `${y}-${String(m ?? 1).padStart(2, '0')}-01`, to = `${y}-${String(m ?? 12).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  const label = m ? `${monthName(m, lang)} ${y}` : (lang === 'fr' ? `année ${y}` : `anno ${y}`);
  return { from, to, year: y, month: m, label };
}

export const ACC_KIND: Record<string, [string, string]> = {
  bank: ['Banca', 'Banque'], cash: ['Cassa', 'Caisse'], mobile: ['Portafoglio elettronico', 'Portefeuille électronique'], advance: ['Anticipo', 'Avance'],
};

export async function loadPrimaNota(sb: Sb, opt: { year: number; month: number | null; account?: string | null; lang: 'it' | 'fr' }): Promise<PnData> {
  const { lang } = opt;
  const fr = lang === 'fr';
  const period = pnPeriod(opt.year, opt.month, lang);
  const accFilter = opt.account && /^[0-9a-f-]{36}$/i.test(opt.account) ? [opt.account] : null;
  const [{ data: rows, error }, { data: accs }, { data: rates }] = await Promise.all([
    sb.rpc('cash_journal', { p_from: period.from, p_to: period.to, p_accounts: accFilter }),
    sb.from('accounts').select('id, name_it, name_fr, kind, location, currency, sort, active'),
    sb.from('fx_rates').select('year, month, rate').order('year', { ascending: false }).order('month', { ascending: false }).limit(240),
  ]);
  if (error) throw new Error(error.message);
  type R = { account_id: string; row_kind: 'open' | 'mov'; movement_id: string | null; side: string | null; ref: string | null; op_date: string; description: string | null;
    kind: string | null; status: 'recorded' | 'verified' | null; amount: string; amount_eur: string | null; fx_rate: string | null; currency: string;
    category_code: string | null; category_it: string | null; category_fr: string | null; project_name: string | null; counterparty_name: string | null;
    other_it: string | null; other_fr: string | null; docs: string | null; doc_count: number; no_doc_reason: string | null; is_reversal: boolean };
  type A = { id: string; name_it: string; name_fr: string | null; kind: string; location: string; currency: string; sort: number; active: boolean };
  const meta = new Map(((accs ?? []) as A[]).map((a) => [a.id, a]));
  // cambio per il controvalore in euro dei saldi in ariary: il tasso del mese di fine periodo (o l'ultimo prima)
  const endKey = Number(period.to.slice(0, 4)) * 100 + Number(period.to.slice(5, 7));
  const fxRow = ((rates ?? []) as { year: number; month: number; rate: string }[]).find((x) => x.year * 100 + x.month <= endKey);
  const fx = fxRow ? { rate: Number(fxRow.rate), label: `${monthName(fxRow.month, lang)} ${fxRow.year}` } : null;

  const by = new Map<string, R[]>();
  for (const r of (rows ?? []) as R[]) by.set(r.account_id, [...(by.get(r.account_id) ?? []), r]);
  const out: PnAccount[] = [];
  for (const [id, rs] of by) {
    const a = meta.get(id);
    if (!a) continue;
    const open = rs.find((r) => r.row_kind === 'open');
    const opening = r2(Number(open?.amount ?? 0));
    let bal = opening, n = 0;
    const lines: PnLine[] = rs.filter((r) => r.row_kind === 'mov').map((r) => {
      const amt = Number(r.amount);
      bal = r2(bal + amt);
      const transfer = r.kind === 'transfer';
      const other = fr ? r.other_fr || r.other_it : r.other_it;
      const party = transfer ? `${r.side === 'to' ? (fr ? 'Depuis' : 'Da') : (fr ? 'Vers' : 'Verso')} ${other ?? '–'}` : r.counterparty_name ?? '';
      const voce = transfer ? (fr ? 'Virement interne' : 'Giroconto') : r.category_code ? (fr ? r.category_fr || r.category_it : r.category_it) ?? '' : '';
      return {
        n: ++n, id: r.movement_id ?? '', date: ymd(r.op_date), ref: r.ref ?? '', description: r.description ?? '', reversal: r.is_reversal,
        code: transfer ? '' : r.category_code ?? '', voce, project: r.project_name ?? '', party,
        docs: r.docs ?? '', noDoc: r.no_doc_reason, docCount: r.doc_count ?? 0,
        inflow: amt > 0 ? r2(amt) : 0, outflow: amt < 0 ? r2(-amt) : 0, balance: bal,
        eur: r.amount_eur === null ? null : r2(Number(r.amount_eur)), fx: r.fx_rate === null ? null : Number(r.fx_rate),
        status: r.status === 'verified' ? 'verified' : 'recorded', transfer,
      };
    });
    const inflow = r2(lines.reduce((s, l) => s + l.inflow, 0)), outflow = r2(lines.reduce((s, l) => s + l.outflow, 0));
    const closing = r2(opening + inflow - outflow);
    // conti vuoti (saldo zero e nessun movimento) fuori, salvo quando è proprio quello scelto
    if (!accFilter && !lines.length && Math.abs(opening) < 0.005) continue;
    const cur = (a.currency ?? open?.currency ?? 'EUR').trim();
    out.push({ id, name: fr ? a.name_fr || a.name_it : a.name_it, kind: a.kind, location: a.location, currency: cur, active: a.active,
      opening, inflow, outflow, closing, closingEur: cur === 'EUR' ? closing : fx ? r2(closing / fx.rate) : null,
      lines, unverified: lines.filter((l) => l.status === 'recorded').length });
  }
  const order = (x: PnAccount) => meta.get(x.id)?.sort ?? 999;
  out.sort((a, b) => (a.location === b.location ? 0 : a.location === 'IT' ? -1 : 1) || order(a) - order(b) || a.name.localeCompare(b.name));
  const now = new Date().toLocaleString(fr ? 'fr-FR' : 'it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Indian/Antananarivo' });
  return { period, accounts: out, fx, generated: now };
}

export const pnDates = (p: PnPeriod) => `${dmy(p.from)} – ${dmy(p.to)}`;
export { dmy };
