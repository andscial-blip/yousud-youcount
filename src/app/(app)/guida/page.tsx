import Link from 'next/link';
import { requireMe } from '@/lib/session';
import { HELP, HELP_SECTIONS, OP_HELP } from '@/lib/help';
import { PrintButton } from '@/components/PrintButton';
import { GuideSearch } from '@/components/GuideSearch';
import { CIcon } from '@/components/CIcon';
import { GUIDE_TASKS } from '@/lib/guide-tasks';
import { STAFF, can } from '@/lib/session';

export const dynamic = 'force-dynamic';

const anchor = (href: string) => href.replace(/\W+/g, '-').replace(/^-|-$/g, '') || 'home';
const SEC_IC: Record<string, string> = { start: 'info', home: 'home', mov: 'list', cassa: 'bank', bud: 'wallet', prj: 'brief', anal: 'chart', docs: 'receipt', set: 'gear' };

// Guida: i primi passi in quattro schede, poi gli argomenti per sezione (gli stessi testi di «Come funziona questa scheda» di ogni pagina),
// ognuno richiudibile, con ricerca. Stampabile in PDF (la stampa apre tutto).
export default async function Guide() {
  const { lang, me } = await requireMe();
  const staff = can(me, STAFF);
  const tasks = GUIDE_TASKS.filter((g) => (staff ? !g.op : !g.staff));
  // operatore: solo le pagine che può usare (revisione 19/11: Preventivo, Utenti, Riconciliazione… non lo riguardano)
  const OP_HREFS = new Set(['/nuovo', '/guida', '/', '/movimenti', '/rimborsi', '/documenti', '/documenti-emessi', '/anticipi', '/prima-nota', '/altro', '/account', '/sincronizzazione'])   // 1/12: senza Scadenze, Conti e Progetti;
  const HELPV = staff ? HELP : HELP.filter((h) => OP_HREFS.has(h.href));
  const SECV = HELP_SECTIONS.filter((x) => HELPV.some((h) => h.sec === x.id));
  const L = (it: string, fr: string) => (lang === 'fr' ? fr : it);
  return (
    <div className="stack guide">

      <section className="g-hero2">
        <div className="g-h2row"><div><h2>{L('Come faccio a…', 'Comment faire pour…')}</h2>
          <p className="muted">{L('Le domande più frequenti, ognuna in pochi passi. Sotto, ogni pagina spiegata una per una: la stessa spiegazione si apre da ogni pagina con «Come funziona questa scheda».', 'Les questions les plus fréquentes, chacune en quelques étapes. En dessous, chaque page expliquée une par une : la même explication s’ouvre depuis chaque page avec « Comment fonctionne cet onglet ».')}</p></div>
          <PrintButton label={L('Stampa o salva in PDF', 'Imprimer ou enregistrer en PDF')} /></div>
        <GuideSearch placeholder={L('Cerca nella Guida', 'Chercher dans le guide')}
          none={L('Nessun argomento trovato.', 'Aucun sujet trouvé.')} />
      </section>

      <section className="panel g-tasks">
        {tasks.map((g, i) => {
          const [q, steps] = lang === 'fr' ? g.fr : g.it;
          return (
            <details key={g.id} id={`come-${g.id}`} className="g-task" data-k={g.k ?? ''} open={i === 0}>
              <summary><span className="hic"><CIcon name={g.ic} size={16} /></span><span className="gt-q">{q}</span><CIcon name="arrow" size={16} /></summary>
              <div className="gt-b">
                <ol>{steps.map((st, k) => <li key={k}>{st}</li>)}</ol>
                <Link className="btn small primary no-print" href={g.href}>{L('Portami lì', 'M’y emmener')} →</Link>
              </div>
            </details>
          );
        })}
      </section>

      <h2 className="g-ref-h">{L('Tutte le pagine, una per una', 'Toutes les pages, une par une')}</h2>
      <nav className="g-idx no-print" aria-label={L('Sezioni', 'Sections')}>
        {SECV.map((s) => (
          <a key={s.id} href={`#sec-${s.id}`}><CIcon name={SEC_IC[s.id] ?? 'info'} size={16} /><span>{lang === 'fr' ? s.fr : s.it}</span>
            <small>{HELPV.filter((h) => h.sec === s.id).length}</small></a>
        ))}
      </nav>

      {SECV.map((s) => {
        const items = HELPV.filter((h) => h.sec === s.id);
        if (!items.length) return null;
        return (
          <section key={s.id} className="panel g-sec" id={`sec-${s.id}`}>
            <div className="panel-h"><h2 className="h-ic"><span className="hic"><CIcon name={SEC_IC[s.id] ?? 'info'} size={15} /></span>{lang === 'fr' ? s.fr : s.it}</h2></div>
            {items.map((h) => {
              const [title, paras0] = lang === 'fr' ? h.fr : h.it;
              // T1 (giro 16): l'operatore legge la versione scritta per lui (la stessa di «Come funziona questa scheda»), non quella dell'amministratore
              const opv = !staff ? OP_HELP[h.href] : undefined;
              const paras = opv ? (lang === 'fr' ? opv.fr : opv.it) : paras0;
              return (
                <details key={h.href} id={anchor(h.href)} className="g-topic">
                  <summary><span>{title}</span><CIcon name="arrow" size={16} /></summary>
                  <div className="g-body">
                    {paras.map((p, k) => <p key={k}>{p}</p>)}
                    <Link className="btn small no-print" href={h.href}>{L('Vai alla pagina', 'Aller à la page')} →</Link>
                  </div>
                </details>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
