'use client';
import { orgYear } from '@/lib/today';
import { InfoButton } from './InfoButton';
import { LangSwitch } from './LangSwitch';
// Cornice dell'app come Cairn (src/components/shell.tsx): menu laterale; intestazione con icona della sezione, titolo,
// sottotitolo, Cerca, anno e «Nuovo movimento»; sotto-schede. Tablet: colonna di icone. Telefono: barra in alto e in basso.
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CIcon } from './CIcon';
import { YEAR_PATHS } from '@/lib/nav';

export type NavSub = { href: string; label: string };
export type NavSec = { id: string; label: string; hint: string; ic: string; subs: NavSub[]; also?: string[] };

export function locateNav(secs: NavSec[], path: string) {
  let best: { sec: NavSec; sub: NavSub | null; len: number } | null = null;
  for (const sec of secs) {
    for (const sub of sec.subs) {
      const hit = sub.href === '/' ? path === '/' : path === sub.href || path.startsWith(sub.href + '/');
      if (hit && (!best || sub.href.length > best.len)) best = { sec, sub, len: sub.href.length };
    }
    for (const a of sec.also ?? []) if (!best && (path === a || path.startsWith(a + '/'))) best = { sec, sub: null, len: a.length };
  }
  return best ? { sec: best.sec, sub: best.sub } : { sec: null, sub: null };
}

export function SideNav({ secs, label, home }: { secs: NavSec[]; label: string; home?: string }) {
  const path = usePathname();
  const active = locateNav(secs, path).sec?.id;
  return (
    <nav className="side-nav" aria-label={label}>
      {secs.map((s) => (
        <Link key={s.id} href={s.subs[0]!.href} className="side-link" aria-current={active === s.id ? 'page' : undefined} title={s.label}>
          <CIcon name={s.ic} size={18} />{s.id === 'home' && home ? <><span className="lbl-full">{s.label}</span><span className="lbl-rail">{home}</span></> : <span>{s.label}</span>}
        </Link>
      ))}
    </nav>
  );
}

type HeadLabels = { lang?: 'it' | 'fr'; op?: boolean; search: string; year: string; newMov: string; subnav: string; brand: string; cmdPh: string; searchMov: string; goTo: string; none: string };

export function PageHeader({ secs, labels, canWrite, years, phoneBrand, phoneSync }: {
  secs: NavSec[]; labels: HeadLabels; canWrite: boolean; years: number[];
  phoneBrand: React.ReactNode; phoneSync: React.ReactNode;
}) {
  const path = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  const { sec, sub } = locateNav(secs, path);
  const [cmd, setCmd] = useState(false);
  // «Indietro»: torna alla pagina precedente dentro l'app; alla prima pagina aperta porta alla scheda principale della sezione
  const seen = useRef(0);
  const qs = sp.toString();
  useEffect(() => { seen.current += 1; }, [path, qs]);
  const home = sec && sec.subs[0] && sec.subs[0].href !== path ? sec.subs[0].href : '/';
  const goBack = () => { if (seen.current > 1 && window.history.length > 1) router.back(); else router.push(home); };
  // tra le sotto-schede resta l'anno scelto (e, nel Preventivo, la versione che si sta guardando)
  const subHref = (href: string) => {
    const q = new URLSearchParams();
    if (YEAR_PATHS.includes(href) && sp.get('anno')) q.set('anno', sp.get('anno')!);
    if (sec?.id === 'bud' && sp.get('v')) q.set('v', sp.get('v')!);
    const t = q.toString();
    return t ? `${href}?${t}` : href;
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCmd(true); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  // titolo della scheda del browser: nome della pagina e della sezione, nella lingua dell'utente (revisione 14/11)
  const pageTitle = path === '/altro' ? 'Menu' : sec ? (sub && sub.label !== sec.label ? `${sub.label} · ${sec.label}` : sec.label) : '';
  // su telefono, durante lo scorrimento, logo, comandi e «Come si fa» rientrano: restano titolo e schede (P2-22).
  // Due soglie diverse per accendere e spegnere, così l'intestazione che cambia altezza non fa tremare la pagina.
  useEffect(() => {
    const root = document.documentElement;
    let on = false;
    const f = () => {
      const y = window.scrollY;
      if (!on && y > 160) { on = true; root.setAttribute('data-scrolled', ''); }
      else if (on && y < 24) { on = false; root.removeAttribute('data-scrolled'); }
    };
    f();
    window.addEventListener('scroll', f, { passive: true });
    return () => { window.removeEventListener('scroll', f); root.removeAttribute('data-scrolled'); };
  }, [path]);
  useEffect(() => { if (pageTitle) document.title = `${pageTitle} · YouCount`; }, [pageTitle, path]);
  const isMenu = path === '/altro';
  const isTab = isMenu || secs.some((x) => x.subs.some((y) => y.href === path));
  const phoneSub = sec?.id === 'set' && !!sub && !isMenu;
  const year = Number(sp.get('anno')) || orgYear();
  const setYear = (y: number) => {
    const q = new URLSearchParams(sp.toString()); q.set('anno', String(y));
    router.push(`${path}?${q.toString()}`);
  };
  // 1/12: l'operatore lavora sull'anno in corso e non ha «Chiedi all'AI» (le sue pagine non usano l'anno)
  const showYear = !labels.op && (YEAR_PATHS.includes(path) || /^\/progetti\/[^/]+$/.test(path));
  const ys = years.includes(year) ? years : [...years, year].sort((a, b) => b - a);
  return (
    <header className="phead">
      <div className="phead-row">
        <Link href="/" className="pbrand only-phone" aria-label={labels.brand}>{phoneBrand}</Link>
        {/* la freccia c'è solo nelle pagine di dettaglio: sulle schede di primo livello non c'è un «prima» a cui tornare (P2-5) */}
        {/* le schede di Impostazioni su telefono non hanno la riga delle schede: la freccia riporta al menu */}
        {phoneSub && <Link className="pback only-phone" href="/altro" aria-label={labels.lang === 'fr' ? 'Retour au menu' : 'Torna al menu'}><CIcon name="back" size={20} /></Link>}
        {path !== '/' && !isTab && <button type="button" className={phoneSub ? 'pback not-phone' : 'pback'} onClick={goBack} aria-label={labels.lang === 'fr' ? 'Retour à la page précédente' : 'Torna alla pagina precedente'}
          title={labels.lang === 'fr' ? 'Retour' : 'Indietro'}><CIcon name="back" size={20} /></button>}
        {sec && <span className="picon not-phone" aria-hidden="true"><CIcon name={sec.ic} size={22} /></span>}
        {/* «Altro» su telefono è il menu; in Impostazioni su telefono il titolo è la scheda aperta (P2-4) */}
        <div className="ptitle"><h1>{isMenu ? 'Menu' : phoneSub ? <><span className="not-phone">{sec?.label}</span><span className="only-phone">{sub!.label}</span></> : sec?.label ?? labels.brand}</h1>{sec?.hint && !isMenu && <p>{sec.hint}</p>}</div>
        <div className="pctl">
          <span className="only-phone">{phoneSync}</span>
          <button type="button" className="btn ghost searchbtn" onClick={() => setCmd(true)} aria-label={`${labels.search} ⌘K`} title={`${labels.search} (⌘K)`}>
            <CIcon name="search" size={16} /><span className="not-phone">{labels.search}</span><kbd className="not-phone">⌘K</kbd>
          </button>
          {!labels.op && <Link className="btn ghost askbtn" href="/chiedi" title={labels.lang === 'fr' ? 'Demander à l\'IA' : 'Chiedi all\'AI'} aria-label={labels.lang === 'fr' ? 'Demander à l\'IA' : 'Chiedi all\'AI'}>
            <CIcon name="spark" size={16} /><span className="not-phone">{labels.lang === 'fr' ? 'IA' : 'AI'}</span></Link>}
          <LangSwitch lang={labels.lang ?? 'it'} />
          {showYear && (
            <label className="yearsel"><span className="vh">{labels.year}</span>
              <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label={labels.year}>
                {ys.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          )}
          {canWrite && <Link className="btn primary not-phone" href="/nuovo" aria-label={labels.newMov}><CIcon name="plus" size={16} /><span>{labels.newMov.split(' ')[0]}<span className="lbl-rest"> {labels.newMov.split(' ').slice(1).join(' ')}</span></span></Link>}
        </div>
      </div>
      {/* sotto-schede e, sulla stessa riga a destra, «Come funziona questa scheda» (scelta del 12/11: più visibile dell'icona) */}
      <div className="subrow">
        {sec && sec.subs.length > 1 && !isMenu && (
          <nav className="subnav" data-sec={sec.id} aria-label={`${labels.subnav}: ${sec.label}`}>
            {sec.subs.map((x) => (
              <Link key={x.href} href={subHref(x.href)} aria-current={sub?.href === x.href ? 'page' : undefined}>{x.label}</Link>
            ))}
          </nav>
        )}
        <InfoButton path={path} lang={labels.lang ?? 'it'} line op={labels.op} />
      </div>
      {cmd && <CommandPalette secs={secs} onClose={() => setCmd(false)} labels={labels} />}
    </header>
  );
}

// Cerca (⌘K), come Cairn: vai a una sezione o cerca un testo nei movimenti.
function CommandPalette({ secs, onClose, labels }: { secs: NavSec[]; onClose: () => void; labels: HeadLabels }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const router = useRouter();
  const norm = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const all = useMemo(() => secs.flatMap((s) => s.subs.map((x) => ({ href: x.href, label: x.label, sub: s.label === x.label ? s.hint : s.label, ic: s.ic, group: labels.goTo }))), [secs, labels.goTo]);
  const t = norm(q.trim());
  const shown = [
    ...(t ? [{ href: `/movimenti?q=${encodeURIComponent(q.trim())}`, label: labels.searchMov.replace('{q}', q.trim()), sub: '', ic: 'search', group: labels.search }] : []),
    ...all.filter((i) => !t || t.split(/\s+/).every((w) => norm(`${i.label} ${i.sub}`).includes(w))),
  ].slice(0, 30);
  useEffect(() => { setSel(0); }, [q]);
  const run = (i?: (typeof shown)[number]) => { if (!i) return; onClose(); router.push(i.href); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((v) => Math.min(shown.length - 1, v + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((v) => Math.max(0, v - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(shown[sel]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };
  let last = '';
  return (
    <div className="cmdk-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label={labels.search} onKeyDown={onKey}>
        <div className="cmdk-in">
          <CIcon name="search" size={18} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={labels.cmdPh} aria-label={labels.search}
                 role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant={shown[sel] ? `cmdk-${sel}` : undefined} />
          <kbd>esc</kbd>
        </div>
        <ul className="cmdk-list" id="cmdk-list" role="listbox">
          {shown.length === 0 && <li className="cmdk-empty">{labels.none}</li>}
          {shown.map((i, n) => {
            const head = i.group !== last ? (last = i.group, <li className="cmdk-g" role="presentation" key={'g' + i.group}>{i.group}</li>) : null;
            return [head, (
              <li key={i.href + n} id={`cmdk-${n}`} role="option" aria-selected={n === sel} className="cmdk-it" onMouseMove={() => setSel(n)} onClick={() => run(i)}>
                <CIcon name={i.ic} size={16} /><span><b>{i.label}</b>{i.sub && <small>{i.sub}</small>}</span>
              </li>)];
          })}
        </ul>
      </div>
    </div>
  );
}

// Telefono: Dashboard, Movimenti, «+» al centro, Tesoreria, Altro (le altre sezioni in un foglio).
export function BottomNav({ secs, labels, canWrite }: { secs: NavSec[]; labels: { more: string; home?: string; newMov: string; other: string; close: string; signOut: React.ReactNode }; canWrite: boolean }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  useEffect(() => { setMore(false); }, [path]);
  if (path.startsWith('/nuovo') || path.endsWith('/modifica')) return null;
  const active = locateNav(secs, path).sec?.id;
  const MAIN = ['home', 'mov', 'cassa'];
  const tab = (id: string) => {
    const s = secs.find((x) => x.id === id);
    if (!s) return <span key={id} />;
    return <Link key={id} href={s.subs[0]!.href} aria-current={active === id ? 'page' : undefined}><CIcon name={s.ic} size={20} /><span>{id === 'home' && labels.home ? labels.home : id === 'cassa' && s.subs.length === 1 ? s.subs[0]!.label : s.label}</span></Link>;
  };
  const others = secs.filter((s) => !MAIN.includes(s.id));
  return (
    <>
      <nav className="bnav" aria-label={labels.other}>
        {tab('home')}{tab('mov')}
        {canWrite ? <Link className="bplus" href="/nuovo" aria-label={labels.newMov}><CIcon name="plus" size={22} /></Link> : <span />}
        {tab('cassa')}
        <button type="button" aria-current={others.some((s) => s.id === active) ? 'page' : undefined} aria-expanded={more} onClick={() => setMore(true)}>
          <CIcon name="more" size={20} /><span>{labels.more}</span>
        </button>
      </nav>
      {more && (
        <div className="sheet-bg" onClick={(e) => { if (e.target === e.currentTarget) setMore(false); }}>
          <div className="sheet sheet-menu" role="dialog" aria-modal="true" aria-label={labels.other}>
            <div className="sheet-h"><h2>{labels.other}</h2><div className="spacer" /><button className="btn ghost" type="button" onClick={() => setMore(false)}>{labels.close}</button></div>
            <div className="sheet-b">
              <ul className="menu-list">
                {others.map((s) => (<li key={s.id}><Link href={s.subs[0]!.href}><CIcon name={s.ic} size={20} /><span><b>{s.label}</b><small>{s.hint}</small></span></Link></li>))}
                <li>{labels.signOut}</li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
