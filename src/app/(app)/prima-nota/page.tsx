import { orgYear } from '@/lib/today';
import Link from 'next/link';
import { requireMe } from '@/lib/session';
import { date, money, num } from '@/lib/format';
import { ACC_KIND, loadPrimaNota, monthName, pnDates, type PnAccount } from '@/lib/prima-nota';
import { ErrorNote, H2, PageHead } from '@/components/Page';
import { FilterBar } from '@/components/FilterBar';
import { CountryMark } from '@/components/CountryMark';
import { DocIndicator, Ico, StatusChip } from '@/components/Ui';

export const dynamic = 'force-dynamic';

// Prima nota di cassa e banca (4/12/2026): per ogni conto il saldo all'inizio del periodo, i movimenti registrati e
// verificati in ordine di data con entrate, uscite e saldo progressivo, i totali e il saldo finale. L'Excel e il PDF
// (/api/v1/prima-nota) hanno gli stessi numeri, con logo e dati dell'ente. L'operatore vede solo i propri anticipi.
export default async function PrimaNota({ searchParams }: { searchParams: Promise<{ anno?: string; mese?: string; conto?: string }> }) {
  const sp = await searchParams;
  const { supabase, me, t, lang } = await requireMe();
  const L = (it: string, fr: string) => (lang === 'fr' ? fr : it);
  const year = Number(sp.anno) || orgYear();
  const month = Number(sp.mese) >= 1 && Number(sp.mese) <= 12 ? Number(sp.mese) : null;
  let data: Awaited<ReturnType<typeof loadPrimaNota>> | null = null, err: { message: string } | null = null;
  try { data = await loadPrimaNota(supabase, { year, month, lang }); } catch (e) { err = { message: e instanceof Error ? e.message : String(e) }; }
  const all = data?.accounts ?? [];
  const sel = all.find((a) => a.id === sp.conto) ?? null;
  const shown = sel ? [sel] : all;
  const op = me?.role === 'operator';
  const q = (o: Record<string, string | number | null | undefined>) => {
    const u = new URLSearchParams({ anno: String(year) });
    for (const [k, v] of Object.entries({ mese: month, conto: sel?.id, ...o })) if (v) u.set(k, String(v)); else u.delete(k);
    return u.toString();
  };
  const exp = (f: 'xlsx' | 'pdf') => `/api/v1/prima-nota?${q({ formato: f })}`;
  const m = (v: number, cur: string) => money(v, cur, lang);
  // nelle tabelle dei conti la valuta è nell'intestazione: le cifre restano strette e allineate
  const n = (v: number, cur: string) => num(v, lang, cur === 'MGA' ? 0 : 2);
  const unv = shown.reduce((s, a) => s + a.unverified, 0), movs = shown.reduce((s, a) => s + a.lines.length, 0);
  const totEur = shown.every((a) => a.closingEur !== null) ? shown.reduce((s, a) => s + (a.closingEur ?? 0), 0) : null;
  const MESI = Array.from({ length: 12 }, (_, i) => monthName(i + 1, lang));
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  const Journal = ({ a }: { a: PnAccount }) => (
    <section className="panel pn-acc" id={`c-${a.id}`}>
      <div className="panel-h pn-h">
        <CountryMark loc={a.location} label={a.location === 'MG' ? 'Madagascar' : L('Italia', 'Italie')} size={26} />
        <h2 className="pn-name">{a.name}<small>{ACC_KIND[a.kind]?.[lang === 'fr' ? 1 : 0]} · {a.currency}</small></h2>
        <div className="spacer" />
        <span className="pn-end num"><small>{L('Saldo finale', 'Solde final')}</small><b className={a.closing < -0.004 ? 'neg' : ''}>{m(a.closing, a.currency)}</b></span>
      </div>
      <div className="pn-tw"><table className="t keep pn-t">
        <thead><tr>
          <th className="pn-n">{L('N.', 'N°')}</th><th>{t('date')}</th><th>{t('description')}</th><th>{L('Voce', 'Poste')}</th><th><span className="sr-only">{L('Giustificativo', 'Justificatif')}</span></th>
          <th className="r">{L('Entrate', 'Recettes')} <span className="pn-cur">{a.currency}</span></th><th className="r">{L('Uscite', 'Dépenses')} <span className="pn-cur">{a.currency}</span></th>
          <th className="r">{L('Saldo', 'Solde')} <span className="pn-cur">{a.currency}</span></th><th>{t('status')}</th>
        </tr></thead>
        <tbody>
          <tr className="pn-open"><td /><td className="num nw">{date(data!.period.from)}</td><td colSpan={5}><b>{L('Saldo iniziale', 'Solde initial')}</b></td>
            <td className="r num nw"><b>{n(a.opening, a.currency)}</b></td><td /></tr>
          {a.lines.map((l) => (
            <tr key={`${l.id}-${l.n}`}>
              <td className="pn-n muted num">{l.n}</td>
              <td className="num nw">{date(l.date)}<div className="muted small nw">{l.ref.replace(/-/g, '\u2011')}</div></td>
              <td className="mv-d"><Link className="rowlink" href={`/movimenti/${l.id}`}>{l.description || '–'}</Link>{l.reversal && <span className="chip tiny">{t('reversal')}</span>}
                {l.party && <div className="muted small">{l.party}</div>}</td>
              <td>{l.code ? <><b className="pn-code">{l.code}</b> {l.voce}</> : l.voce}{l.project && <div className="muted small">{l.project}</div>}</td>
              <td className="pn-doc">{!l.transfer && <DocIndicator count={l.docCount} noDocReason={l.noDoc}
                labels={{ has: l.docs ? `${t('doc_has')}: ${l.docs}` : t('doc_has'), missing: t('doc_missing'), none: t('doc_none') }} />}</td>
              <td className="r num nw pn-in">{l.inflow ? n(l.inflow, a.currency) : ''}</td>
              <td className="r num nw pn-out">{l.outflow ? n(l.outflow, a.currency) : ''}</td>
              <td className={`r num nw pn-bal${l.balance < -0.004 ? ' neg' : ''}`}>{n(l.balance, a.currency)}</td>
              <td><StatusChip s={l.status} label={t(`st_${l.status}`)} /></td>
            </tr>))}
          {!a.lines.length && <tr><td /><td colSpan={8} className="muted">{L('Nessun movimento nel periodo.', 'Aucun mouvement sur la période.')}</td></tr>}
        </tbody>
        <tfoot>
          <tr className="pn-tot"><td /><td /><td colSpan={3}>{L('Totale del periodo', 'Total de la période')}</td>
            <td className="r num nw">{n(a.inflow, a.currency)}</td><td className="r num nw">{n(a.outflow, a.currency)}</td><td /><td /></tr>
          <tr className="pn-close"><td /><td className="num nw">{date(data!.period.to)}</td><td colSpan={5}>{L('Saldo finale', 'Solde final')}</td>
            <td className="r num nw">{n(a.closing, a.currency)}</td><td>{a.currency !== 'EUR' && a.closingEur !== null ? <span className="pn-eur">≈ {m(a.closingEur, 'EUR')}</span> : null}</td></tr>
        </tfoot>
      </table></div>
      {/* telefono: una scheda per movimento, con il saldo dopo il movimento */}
      <ul className="pn-cards">
        <li className="pn-c-open"><span>{L('Saldo iniziale', 'Solde initial')} · {date(data!.period.from)}</span><b className="num">{m(a.opening, a.currency)}</b></li>
        {a.lines.map((l) => (
          <li key={`${l.id}-${l.n}`}><Link href={`/movimenti/${l.id}`}>
            <span className="pn-c-n num">{l.n}</span>
            <div className="mc-m"><b className="mc-t">{l.description || '–'}</b>
              <span className="mc-s">{[date(l.date), l.code || (l.transfer ? l.voce : null), l.party || null].filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}</span>
              <span className="mc-c"><StatusChip s={l.status} label={t(`st_${l.status}`)} />{l.reversal && <span className="chip tiny">{t('reversal')}</span>}</span></div>
            <span className="mc-a two num"><b className={l.inflow ? 'pn-in' : ''}>{l.inflow ? `+${m(l.inflow, a.currency)}` : `−${m(l.outflow, a.currency)}`}</b>
              <small>{L('saldo', 'solde')} {m(l.balance, a.currency)}</small></span>
          </Link></li>))}
        {!a.lines.length && <li className="pn-c-none muted">{L('Nessun movimento nel periodo.', 'Aucun mouvement sur la période.')}</li>}
        <li className="pn-c-tot"><span>{L('Entrate', 'Recettes')}</span><b className="num pn-in">{a.inflow ? `+${m(a.inflow, a.currency)}` : m(0, a.currency)}</b></li>
        <li className="pn-c-tot"><span>{L('Uscite', 'Dépenses')}</span><b className="num">{a.outflow ? `−${m(a.outflow, a.currency)}` : m(0, a.currency)}</b></li>
        <li className="pn-c-close"><span>{L('Saldo finale', 'Solde final')} · {date(data!.period.to)}</span><b className="num">{m(a.closing, a.currency)}</b></li>
      </ul>
      {a.unverified > 0 && <div className="panel-f"><span className="muted">{a.unverified === 1 ? L('1 movimento è ancora da verificare.', '1 mouvement est encore à vérifier.')
        : L(`${a.unverified} movimenti sono ancora da verificare.`, `${a.unverified} mouvements sont encore à vérifier.`)}</span></div>}
    </section>
  );

  return (
    <div className="stack pn">
      <PageHead title={`${L('Prima nota', 'Brouillard')} · ${cap(data?.period.label ?? String(year))}`}>
        <div className="pair2"><a className="btn" href={exp('xlsx')}><Ico name="download" />Excel</a><a className="btn" href={exp('pdf')}><Ico name="download" />PDF</a></div>
      </PageHead>
      <ErrorNote prefix={t('error_load')} error={err} />
      <FilterBar action="/prima-nota" lang={lang} hidden={{ anno: String(year) }} className="pn-fbar"
        inline={<>
          <label className="field pn-f"><span className="sr-only">{L('Periodo', 'Période')}</span>
            <select className="input" name="mese" defaultValue={month ? String(month) : ''} aria-label={L('Periodo', 'Période')}>
              <option value="">{L(`Tutto il ${year}`, `Toute l'année ${year}`)}</option>
              {MESI.map((x, i) => <option key={i} value={i + 1}>{cap(x)} {year}</option>)}</select></label>
          {all.length > 1 && <label className="field pn-f"><span className="sr-only">{L('Conto', 'Compte')}</span>
            <select className="input" name="conto" defaultValue={sel?.id ?? ''} aria-label={L('Conto', 'Compte')}>
              <option value="">{L('Tutti i conti', 'Tous les comptes')}</option>
              {all.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
        </>} />
      {data && (
        <div className="kpis dk pn-k">
          {sel ? <>
            <div className="kpi"><div className="l">{L('Saldo iniziale', 'Solde initial')}</div><div className="v num long">{m(sel.opening, sel.currency)}</div><div className="s">{date(data.period.from)}</div></div>
            <div className="kpi"><div className="l">{L('Entrate', 'Recettes')}</div><div className="v num long pn-in">{m(sel.inflow, sel.currency)}</div><div className="s">{L('nel periodo', 'sur la période')}</div></div>
            <div className="kpi"><div className="l">{L('Uscite', 'Dépenses')}</div><div className="v num long">{m(sel.outflow, sel.currency)}</div><div className="s">{L('nel periodo', 'sur la période')}</div></div>
            <div className="kpi"><div className="l">{L('Saldo finale', 'Solde final')}</div><div className={`v num long${sel.closing < -0.004 ? ' neg' : ''}`}>{m(sel.closing, sel.currency)}</div>
              <div className="s">{date(data.period.to)}{sel.currency !== 'EUR' && sel.closingEur !== null ? ` · ≈ ${m(sel.closingEur, 'EUR')}` : ''}</div></div>
          </> : <>
            <div className="kpi"><div className="l">{L('Conti', 'Comptes')}</div><div className="v num long">{shown.length}</div><div className="s">{L('con saldo o movimenti', 'avec solde ou mouvements')}</div></div>
            <div className="kpi"><div className="l">{L('Movimenti', 'Mouvements')}</div><div className="v num long">{movs}</div><div className="s">{pnDates(data.period)}</div></div>
            <div className="kpi"><div className="l">{L('Da verificare', 'À vérifier')}</div><div className="v num long">{unv}</div><div className="s">{unv ? L('registrati, non ancora verificati', 'saisis, pas encore vérifiés') : L('tutto verificato', 'tout est vérifié')}</div></div>
            <div className="kpi"><div className="l">{L('Saldo complessivo', 'Solde total')}</div><div className="v num long">{totEur === null ? '–' : m(totEur, 'EUR')}</div>
              <div className="s">{totEur === null ? L('manca il tasso di cambio', 'taux de change manquant') : data.fx && shown.some((a) => a.currency !== 'EUR') ? L(`ariary al cambio di ${data.fx.label}`, `ariary au taux de ${data.fx.label}`) : L('in euro', 'en euros')}</div></div>
          </>}
        </div>)}
      {data && !shown.length && <section className="panel"><p className="panel-b muted" style={{ margin: 0 }}>{op
        ? L('Nessun anticipo a tuo nome con saldo o movimenti nel periodo.', 'Aucune avance à votre nom avec solde ou mouvements sur la période.')
        : L('Nessun conto con saldo o movimenti nel periodo.', 'Aucun compte avec solde ou mouvements sur la période.')}</p></section>}
      {data && !sel && shown.length > 1 && (
        <section className="panel">
          <div className="panel-h"><H2 text={L('Riepilogo per conto', 'Récapitulatif par compte')} icon="bank" /></div>
          <table className="t pn-sum" data-cards="">
            <thead><tr><th>{L('Conto', 'Compte')}</th><th className="r">{L('Saldo iniziale', 'Solde initial')}</th><th className="r">{L('Entrate', 'Recettes')}</th>
              <th className="r">{L('Uscite', 'Dépenses')}</th><th className="r">{L('Saldo finale', 'Solde final')}</th><th className="r">{L('Da verificare', 'À vérifier')}</th></tr></thead>
            <tbody>{shown.map((a) => (
              <tr key={a.id}>
                <td data-label=""><Link className="pn-sl" href={`/prima-nota?${q({ conto: a.id })}`}><CountryMark loc={a.location} label={a.location === 'MG' ? 'Madagascar' : L('Italia', 'Italie')} size={22} /><span><b>{a.name}</b> <span className="muted small nw">{a.currency}</span></span></Link></td>
                <td className="r num nw" data-label={L('Saldo iniziale', 'Solde initial')}>{m(a.opening, a.currency)}</td>
                <td className="r num nw pn-in" data-label={L('Entrate', 'Recettes')}>{m(a.inflow, a.currency)}</td>
                <td className="r num nw" data-label={L('Uscite', 'Dépenses')}>{m(a.outflow, a.currency)}</td>
                <td className={`r num nw${a.closing < -0.004 ? ' neg' : ''}`} data-label={L('Saldo finale', 'Solde final')}><b>{m(a.closing, a.currency)}</b>
                  {a.currency !== 'EUR' && a.closingEur !== null && <div className="muted small">≈ {m(a.closingEur, 'EUR')}</div>}</td>
                <td className="r num" data-label={L('Da verificare', 'À vérifier')}>{a.unverified || '–'}</td>
              </tr>))}</tbody>
          </table>
        </section>)}
      {shown.map((a) => <Journal key={a.id} a={a} />)}
      {data && shown.length > 0 && <p className="hint pn-note">{L('Comprende i movimenti registrati e quelli verificati; le bozze no. I giroconti compaiono su entrambi i conti. L\'Excel e il PDF hanno gli stessi numeri, con il logo e i dati dell\'associazione.',
        'Comprend les mouvements comptabilisés et vérifiés ; pas les brouillons. Les virements internes figurent sur les deux comptes. L\'Excel et le PDF ont les mêmes chiffres, avec le logo et les coordonnées de l\'association.')}</p>}
    </div>
  );
}
