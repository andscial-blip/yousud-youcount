import { todayYmd } from '@/lib/today';
import { STAFF, can, requireMe } from '@/lib/session';
import { DOC_TYPES } from '@/lib/doc-model';
import { DocForm, type DocInit, type IssuableType } from '@/components/DocForm';
import { docFormContext } from '../context';
import { PageHead, Panel } from '@/components/Page';
import Link from 'next/link';
import { DOC_GROUPS } from '@/lib/doc-model';

export const dynamic = 'force-dynamic';

// Nuovo documento: precompilato dal movimento quando si arriva dal dettaglio (?mov=…).
export default async function NewDoc({ searchParams }: { searchParams: Promise<{ tipo?: string; mov?: string; err?: string; da?: string; progetto?: string; tpl?: string }> }) {
  const sp = await searchParams;
  const { supabase, me, lang } = await requireMe();
  const L = (it: string, fr: string) => (lang === 'fr' ? fr : it);
  if (!Object.keys(DOC_TYPES).includes(sp.tipo ?? '')) return <TypePicker lang={lang} mov={sp.mov} prj={sp.progetto} op={me!.role === 'operator'} />;
  const type = sp.tipo as IssuableType;
  const [{ data: projects }, { data: pms }, mv] = await Promise.all([
    supabase.from('projects').select('id, name').eq('active', true).order('name'),
    supabase.from('payment_methods').select('name_it, name_fr').order('sort'),
    /^[0-9a-f-]{36}$/.test(sp.mov ?? '') ? supabase.from('movements')
      .select('id, ref, kind, account_id, to_account_id, to_amount, fx_rate, op_date, amount, currency, description, project_id, counterparty_id, paid_by, counterparty:counterparties(name), method:payment_methods(name_it, name_fr)')
      .eq('id', sp.mov!).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  type Mv = { id: string; ref: string | null; kind: string; account_id: string | null; to_account_id: string | null; to_amount: string | null; fx_rate: string | null; op_date: string; amount: string; currency: string; description: string | null; project_id: string | null; counterparty_id: string | null;
    paid_by: string | null; counterparty: { name: string } | null; method: { name_it: string; name_fr: string | null } | null };
  const m = mv.data as unknown as Mv | null;
  const priv = m?.counterparty_id && can(me, STAFF)
    ? (await supabase.from('counterparty_private').select('tax_code, address').eq('counterparty_id', m.counterparty_id).maybeSingle()).data : null;
  const method = m?.method ? (lang === 'fr' && m.method.name_fr ? m.method.name_fr : m.method.name_it) : '';
  // «Correggi»: nuova bozza con i dati di un documento già emesso (che si annulla a parte, con il motivo)
  const src = /^[0-9a-f-]{36}$/.test(sp.da ?? '') ? (await supabase.from('issued_docs')
    .select('type, lang, movement_id, project_id, counterparty_id, party_name, party_tax_id, party_address, amount, currency, data, number').eq('id', sp.da!).maybeSingle()).data : null;
  const init: DocInit = src && src.type === type ? { type, lang: src.lang, doc_date: todayYmd(), movement_id: src.movement_id, project_id: src.project_id,
    counterparty_id: src.counterparty_id, party_name: src.party_name, party_tax_id: src.party_tax_id, party_address: src.party_address, amount: src.amount,
    currency: src.currency, data: { ...(src.data ?? {}), fx_rate: undefined } } : {
    type, lang: lang === 'fr' ? 'fr' : 'it', doc_date: todayYmd(), currency: m?.currency ?? 'EUR',
    movement_id: m?.id ?? null, project_id: m?.project_id ?? (/^[0-9a-f-]{36}$/.test(sp.progetto ?? '') ? sp.progetto! : null), counterparty_id: m?.counterparty_id ?? null,
    party_name: m ? (type === 'NRS' || type === 'ASP' ? m.paid_by ?? m.counterparty?.name ?? '' : m.counterparty?.name ?? '') : '', // quietanza: chi riceve è il fornitore, mai chi ha pagato; se manca resta vuoto
    party_tax_id: priv?.tax_code ?? '', party_address: priv?.address ?? '', amount: m ? Number(m.amount) : '',
    data: m ? { method, desc: m.description ?? '', causale_txt: type === 'RIC' ? m.description ?? '' : undefined, received_on: m.op_date, paid_on: m.op_date,
      lines: type === 'NOT' ? [{ d: m.description ?? '', q: 1, p: Number(m.amount) }] : type === 'NRS' ? [{ date: m.op_date, d: m.description ?? '', amt: Number(m.amount), doc: true }] : undefined,
      deduc: false } : { deduc: false },   // la nota sulle agevolazioni fiscali si aggiunge solo se chi emette la spunta (21/11)
  };
  // 8/12: documenti dei giroconti verso il referente in Madagascar (riepilogo anticipi, nota di cambio)
  const dicTpl = type === 'DIC' && (sp.tpl === 'adv' || sp.tpl === 'fx') && m?.kind === 'transfer' && !src ? sp.tpl : null;
  if (dicTpl && m) {
    const { data: accs } = await supabase.from('accounts').select('id, kind, holder, name_it').in('id', [m.account_id, m.to_account_id].filter(Boolean) as string[]);
    const from = accs?.find((a) => a.id === m.account_id), to = accs?.find((a) => a.id === m.to_account_id);
    if (dicTpl === 'adv' && to?.kind === 'advance') {
      const year = m.op_date.slice(0, 4);
      const [{ data: tr }, { data: adv }] = await Promise.all([
        supabase.from('movements').select('id, ref, op_date, amount, account_id').eq('kind', 'transfer').eq('to_account_id', to.id).neq('status', 'draft')
          .is('reverses_id', null).gte('op_date', `${year}-01-01`).lte('op_date', `${year}-12-31`).order('op_date').order('recorded_at'),
        supabase.from('accounts').select('id').eq('kind', 'advance'),
      ]);
      const advIds = new Set((adv ?? []).map((a) => a.id));
      const rows = (tr ?? []).filter((r) => !advIds.has(r.account_id));   // solo ciò che arriva da banca o cassa, non i passaggi tra conti anticipi
      Object.assign(init, { currency: m.currency, amount: '', project_id: null, party_name: to.holder ?? to.name_it ?? '', party_tax_id: '', party_address: '',
        data: { tpl: 'adv', year, rows: rows.map((r) => ({ date: r.op_date, ref: r.ref ?? '', amt: Number(r.amount) })), mov_ids: rows.map((r) => r.id) } });
    } else if (dicTpl === 'fx') {
      Object.assign(init, { currency: 'EUR', amount: m.currency === 'EUR' ? Number(m.amount) : '', project_id: null, party_name: from?.holder ?? to?.holder ?? '', party_tax_id: '', party_address: '',
        data: { tpl: 'fx', mga: m.currency === 'EUR' && m.to_amount ? Number(m.to_amount) : undefined, received_on: m.op_date } });
    }
  }
  const fromNumber = src?.number ?? null;
  const ctx = await docFormContext(supabase);
  return (
    <div className="stack">
      <PageHead title={L(DOC_TYPES[type].it, DOC_TYPES[type].fr)} />
      {sp.err && <div className="note err">{sp.err}</div>}
      {fromNumber && <div className="note">{L(`Nuova bozza con i dati di ${fromNumber}. Dopo averla emessa, annulla ${fromNumber} indicando il motivo.`, `Nouveau brouillon avec les données de ${fromNumber}. Après l'émission, annulez ${fromNumber} en indiquant le motif.`)}</div>}
      <DocForm init={init} lang={lang} projects={projects ?? []} methods={(pms ?? []).map((p) => (lang === 'fr' && p.name_fr ? p.name_fr : p.name_it))}
               back={m ? `/movimenti/${m.id}` : '/documenti-emessi'} {...ctx} movementRate={m?.fx_rate ? Number(m.fx_rate) : null} movementRef={m?.ref ?? null} />
    </div>
  );
}

// Passo 1 del flusso «Emetti nuovo documento»: scegliere il tipo (raggruppati come nell'archivio).
function TypePicker({ lang, mov, prj, op = false }: { lang: 'it' | 'fr'; mov?: string; prj?: string; op?: boolean }) {
  const L = (it: string, fr: string) => (lang === 'fr' ? fr : it);
  const m = (/^[0-9a-f-]{36}$/.test(mov ?? '') ? `&mov=${mov}` : '') + (/^[0-9a-f-]{36}$/.test(prj ?? '') ? `&progetto=${prj}` : '');
  return (
    <div className="stack">
      <PageHead title={L('Emetti nuovo documento', 'Émettre un nouveau document')} />
      {op && <div className="note info">{L('Le quietanze le emetti tu; gli altri documenti li prepari in bozza e li emette un responsabile o un amministratore.', 'Les quittances, vous les émettez vous-même ; les autres documents, vous préparez le brouillon et un responsable ou un administrateur les émet.')}</div>}
      <ol className="steps" aria-label={L('Passaggi', 'Étapes')}>
        <li className="on">{L('Tipo', 'Type')}</li><li>{L('Dati e anteprima', 'Données et aperçu')}</li><li>{L('Bozza salvata', 'Brouillon enregistré')}</li><li>{L('Emissione e PDF', 'Émission et PDF')}</li>
      </ol>
      {/* 1/12: un'unica griglia con tutte le schede (prima un riquadro per categoria, quasi tutti con una sola scheda e due terzi vuoti) */}
      <Panel pad>
        <div className="typecards typegrid">
          {DOC_GROUPS.flatMap((g) => g.types.filter((t) => t !== 'AUT').map((k) => {
            const T = DOC_TYPES[k as keyof typeof DOC_TYPES];
            return <Link key={k} href={`/documenti-emessi/nuovo?tipo=${k}${m}`}><span className="tc-g">{L(g.it, g.fr)}</span><b>{L(T.it, T.fr)}</b><small>{L(...T.what)}</small>
              {op && k !== 'QUI' && <span className="chip tc-resp">{L('prepari la bozza, la emette un responsabile', 'vous préparez le brouillon, un responsable l’émet')}</span>}</Link>;   /* W5 (giro 19) */
          }))}
        </div>
      </Panel>
      <p className="hint">{L('L\'autocertificazione di spesa si genera dal dettaglio di una spesa senza giustificativo, perché riprende i dati del movimento.',
        'L\'attestation de dépense se génère depuis le détail d\'une dépense sans justificatif, car elle reprend les données du mouvement.')}</p>
    </div>
  );
}
