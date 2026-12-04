import 'server-only';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import type { Org } from './doc-model';
import { ACC_KIND, pnDates, type PnAccount, type PnData } from './prima-nota';

// PDF della prima nota (A4 orizzontale): stessa intestazione e stessi colori dell'Excel, un riepilogo e poi
// una sezione per conto (ognuna comincia su una pagina nuova), intestazione della tabella ripetuta a ogni pagina,
// spazio per le firme e numero di pagina in fondo. Font standard del PDF (Helvetica).

const hex = (h: string): RGB => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
const C = {
  navy: hex('2E3D52'), ink: hex('18222F'), muted: hex('556275'), faint: hex('8592A3'), line: hex('D6DDE6'), line2: hex('E7EBF0'),
  band: hex('E3EAF4'), soft: hex('F3F5F8'), white: rgb(1, 1, 1),
  aqua: hex('5FB8A3'), aquaBg: hex('E2F2ED'), aquaTint: hex('F2FAF7'), green: hex('23735F'),
  yellow: hex('E8BE5A'), yellowBg: hex('FFF3D3'), yellowTint: hex('FFFBF0'), amberInk: hex('7A5A12'),
  it: hex('8FAFD6'), itBg: hex('E8F0FA'), mg: hex('A596E6'), mgBg: hex('EEEBFA'), red: hex('B23B32'),
};
const W0 = 841.89, H0 = 595.28, M = 34, W = W0 - 2 * M, BOTTOM = 46;

function clean(font: PDFFont, s: string) {
  const t = s.replace(/[   ]/g, ' ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/−/g, '-');
  let out = '';
  for (const ch of t) { try { font.encodeText(ch); out += ch; } catch { out += '?'; } }
  return out;
}
function wrap(font: PDFFont, size: number, text: string, width: number, max = 6) {
  const lines: string[] = [];
  let line = '';
  for (const w0 of clean(font, text).split(/[ \t\n]+/)) {
    let w = w0;
    // parola più lunga della colonna: la si spezza (meglio che farla uscire)
    while (font.widthOfTextAtSize(w, size) > width && w.length > 1) {
      let k = w.length - 1;
      while (k > 1 && font.widthOfTextAtSize(w.slice(0, k), size) > width) k--;
      if (line) { lines.push(line); line = ''; }
      lines.push(w.slice(0, k)); w = w.slice(k);
    }
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width && line) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > max) { lines.length = max; lines[max - 1] = `${lines[max - 1]!.replace(/.{0,2}$/, '')}…`; }
  return lines;
}

type Col = { key: string; h: string; w: number; num?: boolean; center?: boolean; nowrap?: boolean };
type Cell = { t: string; sub?: string; color?: RGB; bold?: boolean; bg?: RGB; chip?: { bg: RGB; fg: RGB }; span?: number };

export async function primaNotaPdf(data: PnData, org: Org, lang: 'it' | 'fr'): Promise<Uint8Array> {
  const fr = lang === 'fr';
  const L = (it: string, f: string) => (fr ? f : it);
  const loc = fr ? 'fr-FR' : 'it-IT';
  const fmt = (v: number, cur: string) => (Math.abs(v) < 0.005 ? '–' : v.toLocaleString(loc, { useGrouping: 'always', minimumFractionDigits: cur === 'MGA' ? 0 : 2, maximumFractionDigits: cur === 'MGA' ? 0 : 2 } as Intl.NumberFormatOptions));
  const dmy = (d: string) => d.split('-').reverse().join('/');

  const pdf = await PDFDocument.create();
  pdf.setTitle(`${L('Prima nota', 'Brouillard')} ${data.period.label} – ${org.name}`);
  pdf.setAuthor(org.name); pdf.setCreator('YouCount'); pdf.setLanguage(fr ? 'fr-FR' : 'it-IT');
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let logo: PDFImage | null = null;
  if (org.logo) {
    try {
      const bytes = Uint8Array.from(atob(org.logo.data), (c) => c.charCodeAt(0));
      logo = org.logo.mime === 'image/png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    } catch { logo = null; }
  }
  let page: PDFPage = pdf.addPage([W0, H0]);
  let y = H0 - M;
  const text = (s: string, x: number, yy: number, o: { size?: number; font?: PDFFont; color?: RGB } = {}) =>
    page.drawText(clean(o.font ?? reg, s), { x, y: yy, size: o.size ?? 9, font: o.font ?? reg, color: o.color ?? C.ink });
  const right = (s: string, xr: number, yy: number, o: { size?: number; font?: PDFFont; color?: RGB } = {}) => {
    const f = o.font ?? reg, sz = o.size ?? 9, t = clean(f, s);
    page.drawText(t, { x: xr - f.widthOfTextAtSize(t, sz), y: yy, size: sz, font: f, color: o.color ?? C.ink });
  };
  const rect = (x: number, yy: number, w: number, h: number, color: RGB) => page.drawRectangle({ x, y: yy, width: w, height: h, color });

  // intestazione completa: logo, ente, fascia del titolo, riga informativa
  const header = (title: string, info: string) => {
    const top = y;
    let tx = M;
    if (logo) {
      const k = Math.min(58 / logo.width, 58 / logo.height);
      page.drawImage(logo, { x: M, y: top - logo.height * k, width: logo.width * k, height: logo.height * k });
      tx = M + logo.width * k + 16;
    }
    text(org.name, tx, top - 15, { size: 15, font: bold, color: C.navy });
    const l2 = [org.address, org.tax_id && `${L('Codice fiscale', 'Code fiscal')} ${org.tax_id}`].filter(Boolean).join('   ·   ');
    if (l2) text(l2, tx, top - 30, { size: 9 });
    if (org.runts) text(org.runts, tx, top - 42, { size: 8, color: C.muted });
    const l4 = [org.email, org.phone, org.web].filter(Boolean).join('   ·   ');
    if (l4) text(l4, tx, top - 53, { size: 8, color: C.muted });
    y = top - 66;
    rect(M, y - 24, W, 24, C.navy);
    text(title, M + 10, y - 16, { size: 12.5, font: bold, color: C.white });
    y -= 24;
    text(info, M + 10, y - 13, { size: 8, color: C.muted });
    page.drawLine({ start: { x: M, y: y - 19 }, end: { x: M + W, y: y - 19 }, thickness: 0.6, color: C.line });
    y -= 28;
  };
  // riquadri dei numeri chiave, larghezze proporzionali ai pesi
  const tiles = (items: { label: string; value: string; bg: RGB; fg?: RGB; bar: RGB; w: number }[]) => {
    const gap = 6, tot = items.reduce((s, i) => s + i.w, 0), avail = W - gap * (items.length - 1);
    let x = M;
    for (const it of items) {
      const w = (avail * it.w) / tot;
      rect(x, y - 40, w, 40, it.bg);
      rect(x, y - 2, w, 2, it.bar);
      text(it.label, x + 8, y - 13, { size: 7.5, font: bold, color: it.fg ?? C.muted });
      text(it.value, x + 8, y - 31, { size: 13.5, font: bold, color: it.fg ?? C.ink });
      x += w + gap;
    }
    y -= 50;
  };
  const tableHead = (cols: Col[]) => {
    const h = 22;
    rect(M, y - h, W, h, C.navy);
    let x = M;
    for (const c of cols) {
      // le parole dell'intestazione non si spezzano: se una non ci sta, il carattere si rimpicciolisce
      const longest = Math.max(...clean(bold, c.h).split(/\s+/).map((w) => bold.widthOfTextAtSize(w, 7.5)));
      const sz = Math.min(7.5, 7.5 * 0.97 * ((c.w - 8) / Math.max(1, longest)));
      const lines = wrap(bold, sz, c.h, c.w - 8, 2);
      lines.forEach((l, i) => {
        const yy = y - (lines.length === 1 ? 13.5 : 9.5 + i * 8.5);
        if (c.num) right(l, x + c.w - 5, yy, { size: sz, font: bold, color: C.white });
        else if (c.center) text(l, x + (c.w - bold.widthOfTextAtSize(clean(bold, l), sz)) / 2, yy, { size: sz, font: bold, color: C.white });
        else text(l, x + 5, yy, { size: sz, font: bold, color: C.white });
      });
      x += c.w;
    }
    y -= h;
  };
  const newPage = (cont: string, cols: Col[] | null) => {
    page = pdf.addPage([W0, H0]);
    y = H0 - M;
    text(org.name, M, y - 9, { size: 8.5, font: bold, color: C.navy });
    right(cont, M + W, y - 9, { size: 8.5, color: C.muted });
    page.drawLine({ start: { x: M, y: y - 15 }, end: { x: M + W, y: y - 15 }, thickness: 0.6, color: C.line });
    y -= 24;
    if (cols) tableHead(cols);
  };
  // una riga della tabella: ogni cella può avere una seconda riga in grigio (sub)
  const row = (cols: Col[], cells: Cell[], o: { bg?: RGB; size?: number; minH?: number; cont: string; rule?: RGB } = { cont: '' }) => {
    const sz = o.size ?? 7.8;
    // span: la cella occupa anche le colonne seguenti (le loro celle si ignorano)
    const wid = (i: number) => cols.slice(i, i + (cells[i]?.span ?? 1)).reduce((s, c) => s + c.w, 0);
    const hidden = new Set<number>();
    cells.forEach((c, i) => { for (let k = 1; k < (c?.span ?? 1); k++) hidden.add(i + k); });
    const lay = cols.map((c, i) => {
      const cell = cells[i] ?? { t: '' };
      const f = cell.bold ? bold : reg;
      const main = hidden.has(i) ? [] : c.num || c.center || c.nowrap ? [clean(f, cell.t)] : wrap(f, sz, cell.t, wid(i) - 10, 4);
      const sub = cell.sub ? wrap(reg, sz - 0.8, cell.sub, c.w - 10, 3) : [];
      return { main, sub, f };
    });
    const h = Math.max(o.minH ?? 17, ...lay.map((l) => 7 + l.main.length * (sz + 2.2) + l.sub.length * (sz + 1.2)));
    if (y - h < BOTTOM) newPage(o.cont, cols);
    if (o.bg) rect(M, y - h, W, h, o.bg);
    let x = M;
    cols.forEach((c0, i) => {
      if (hidden.has(i)) { x += c0.w; return; }
      const c = { ...c0, w: wid(i) };
      const cell = cells[i] ?? { t: '' };
      const l = lay[i]!;
      if (cell.bg) rect(x, y - h, c.w, h, cell.bg);
      if (cell.chip && cell.t) {
        const tw = bold.widthOfTextAtSize(clean(bold, cell.t), sz - 0.6) + 10;
        page.drawRectangle({ x: x + (c.w - tw) / 2, y: y - 14.5, width: tw, height: 11, color: cell.chip.bg });
        text(cell.t, x + (c.w - tw) / 2 + 5, y - 11.5, { size: sz - 0.6, font: bold, color: cell.chip.fg });
      } else {
        let yy = y - 4 - sz;
        for (const s of l.main) {
          if (c.num) right(s, x + c.w - 5, yy, { size: sz, font: l.f, color: cell.color });
          else if (c.center) text(s, x + (c.w - l.f.widthOfTextAtSize(s, sz)) / 2, yy, { size: sz, font: l.f, color: cell.color ?? C.ink });
          else text(s, x + 5, yy, { size: sz, font: l.f, color: cell.color });
          yy -= sz + 2.2;
        }
        for (const s of l.sub) { text(s, x + 5, yy, { size: sz - 0.8, color: C.muted }); yy -= sz + 1.2; }
      }
      x += c0.w;
    });
    page.drawLine({ start: { x: M, y: y - h }, end: { x: M + W, y: y - h }, thickness: 0.5, color: o.rule ?? C.line2 });
    y -= h;
    return h;
  };
  const notes = (ns: string[], cont: string) => {
    y -= 8;
    for (const n of ns) for (const l of wrap(reg, 7.5, n, W - 20)) {
      if (y - 11 < BOTTOM) newPage(cont, null);
      text(l, M + 10, y - 9, { size: 7.5, color: C.muted }); y -= 11;
    }
  };
  const signatures = (cont: string) => {
    if (y - 60 < BOTTOM) newPage(cont, null);
    y -= 44;
    const w = 190;
    for (const [x, label] of [[M + W * 0.25 - w / 2, L('Il tesoriere', 'Le trésorier')], [M + W * 0.75 - w / 2, L('Il presidente', 'Le président')]] as [number, string][]) {
      page.drawLine({ start: { x, y }, end: { x: x + w, y }, thickness: 0.7, color: C.navy });
      text(label, x + (w - reg.widthOfTextAtSize(clean(reg, label), 8)) / 2, y - 11, { size: 8, color: C.muted });
    }
    y -= 20;
  };
  const fxNote = data.fx ? L(`Saldi in ariary convertiti in euro al cambio di ${data.fx.label}: ${data.fx.rate.toLocaleString('it-IT', { minimumFractionDigits: 2 })} Ar per 1 €.`,
    `Soldes en ariary convertis en euros au taux de ${data.fx.label} : ${data.fx.rate.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} Ar pour 1 €.`) : null;
  const base = L('Comprende i movimenti registrati e quelli verificati; le bozze no. I giroconti compaiono su entrambi i conti, gli storni con il segno opposto all\'originale.',
    'Comprend les mouvements comptabilisés et vérifiés ; pas les brouillons. Les virements internes figurent sur les deux comptes, les extournes avec le signe opposé à l\'original.');
  const gen = `${L('Generata il', 'Générée le')} ${data.generated} ${L('con YouCount', 'avec YouCount')}`;

  // ── riepilogo ──
  const accs = data.accounts;
  if (accs.length !== 1) {
    const cont = `${L('Prima nota', 'Brouillard')} · ${L('riepilogo', 'récapitulatif')} · ${pnDates(data.period)}`;
    header(`${L('PRIMA NOTA DI CASSA E BANCA', 'BROUILLARD DE CAISSE ET DE BANQUE')}  ·  ${data.period.label.toUpperCase()}`,
      `${L('Periodo', 'Période')} ${pnDates(data.period)}   ·   ${L('Importi nella valuta di ogni conto', 'Montants dans la devise de chaque compte')}   ·   ${gen}`);
    const totEur = accs.every((a) => a.closingEur !== null) ? accs.reduce((s, a) => s + (a.closingEur ?? 0), 0) : null;
    const movs = accs.reduce((s, a) => s + a.lines.length, 0), unv = accs.reduce((s, a) => s + a.unverified, 0);
    tiles([
      { label: L('Conti', 'Comptes'), value: String(accs.length), bg: C.soft, bar: C.faint, w: 1 },
      { label: L('Movimenti del periodo', 'Mouvements de la période'), value: String(movs), bg: C.soft, bar: C.faint, w: 1 },
      { label: L('Da verificare', 'À vérifier'), value: String(unv), bg: unv ? C.yellowBg : C.aquaBg, fg: unv ? C.amberInk : C.green, bar: unv ? C.yellow : C.aqua, w: 1 },
      { label: L('Saldo complessivo in euro', 'Solde total en euros'), value: totEur === null ? '–' : `${fmt(totEur, 'EUR')} €`, bg: C.band, fg: C.navy, bar: C.navy, w: 1.4 },
    ]);
    const cols: Col[] = [
      { key: 'p', h: L('Paese', 'Pays'), w: 62 }, { key: 'c', h: L('Conto', 'Compte'), w: 150 }, { key: 't', h: L('Tipo', 'Type'), w: 70 }, { key: 'v', h: L('Valuta', 'Devise'), w: 40 },
      { key: 'o', h: L('Saldo iniziale', 'Solde initial'), w: 72, num: true }, { key: 'i', h: L('Entrate', 'Recettes'), w: 72, num: true }, { key: 'u', h: L('Uscite', 'Dépenses'), w: 72, num: true },
      { key: 'f', h: L('Saldo finale', 'Solde final'), w: 72, num: true }, { key: 'e', h: L('Saldo finale in euro', 'Solde final en euros'), w: 66, num: true },
      { key: 'm', h: L('Movimenti', 'Mouvements'), w: 0, num: true }, { key: 'x', h: L('Da verificare', 'À vérifier'), w: 0, num: true },
    ];
    const rest = W - cols.reduce((s, c) => s + c.w, 0);
    cols[9]!.w = rest / 2; cols[10]!.w = rest / 2;
    tableHead(cols);
    for (const a of accs) {
      const mg = a.location === 'MG';
      const h = row(cols, [
        { t: mg ? 'Madagascar' : L('Italia', 'Italie'), bold: true, color: C.navy, bg: mg ? C.mgBg : C.itBg }, { t: a.name, bold: true, color: C.navy },
        { t: ACC_KIND[a.kind]?.[fr ? 1 : 0] ?? '' }, { t: a.currency },
        { t: fmt(a.opening, a.currency) }, { t: fmt(a.inflow, a.currency), color: C.green, bg: C.aquaTint }, { t: fmt(a.outflow, a.currency), bg: C.yellowTint },
        { t: fmt(a.closing, a.currency), bold: true, color: a.closing < -0.004 ? C.red : C.ink },
        { t: a.closingEur === null ? '–' : fmt(a.closingEur, 'EUR'), color: C.muted }, { t: String(a.lines.length) },
        { t: a.unverified ? String(a.unverified) : '–', bold: !!a.unverified, color: a.unverified ? C.amberInk : C.muted, bg: a.unverified ? C.yellowBg : undefined },
      ], { cont, minH: 20 });
      rect(M, y, 2.5, h, mg ? C.mg : C.it);
    }
    row(cols, [{ t: L('Totale in euro', 'Total en euros'), bold: true, color: C.white, span: 4 }, { t: '' }, { t: '' }, { t: '' }, { t: '' }, { t: '' }, { t: '' }, { t: '' },
      { t: totEur === null ? '–' : fmt(totEur, 'EUR'), bold: true, color: C.white }, { t: String(movs), bold: true, color: C.white }, { t: unv ? String(unv) : '–', bold: true, color: C.white }],
      { bg: C.navy, cont, minH: 22, size: 8.5, rule: C.navy });
    notes([L('Il dettaglio di ogni conto, con tutti i movimenti, il saldo progressivo e i totali, è nelle pagine seguenti.', 'Le détail de chaque compte, avec tous les mouvements, le solde progressif et les totaux, figure dans les pages suivantes.'),
      L('Comprende i movimenti registrati e quelli verificati; le bozze no. I giroconti compaiono su entrambi i conti.', 'Comprend les mouvements comptabilisés et vérifiés ; pas les brouillons. Les virements internes figurent sur les deux comptes.'),
      ...(fxNote ? [fxNote] : [L('Manca il tasso di cambio: i saldi in ariary non sono convertiti in euro.', 'Taux de change manquant : les soldes en ariary ne sont pas convertis en euros.')])], cont);
    signatures(cont);
    if (!accs.length) notes([L('Nessun conto con movimenti o saldo nel periodo.', 'Aucun compte avec mouvements ou solde sur la période.')], cont);
  }

  // ── un conto per sezione ──
  accs.forEach((a: PnAccount, idx) => {
    if (idx > 0 || accs.length !== 1) { page = pdf.addPage([W0, H0]); y = H0 - M; }
    const mga = a.currency !== 'EUR';
    const cont = `${L('Prima nota', 'Brouillard')} · ${a.name} · ${pnDates(data.period)}`;
    const kind = ACC_KIND[a.kind]?.[fr ? 1 : 0] ?? L('Conto', 'Compte');
    header(`${L('PRIMA NOTA', 'BROUILLARD')}  ·  ${a.name.toUpperCase()}`,
      `${L('Periodo', 'Période')} ${pnDates(data.period)}   ·   ${kind}   ·   ${a.currency}   ·   ${a.location === 'MG' ? 'Madagascar' : L('Italia', 'Italie')}   ·   ${gen}`);
    tiles([
      { label: L('Saldo iniziale', 'Solde initial'), value: fmt(a.opening, a.currency), bg: C.soft, bar: C.faint, w: 1 },
      { label: L('Entrate del periodo', 'Recettes de la période'), value: fmt(a.inflow, a.currency), bg: C.aquaBg, fg: C.green, bar: C.aqua, w: 1 },
      { label: L('Uscite del periodo', 'Dépenses de la période'), value: fmt(a.outflow, a.currency), bg: C.yellowBg, fg: C.amberInk, bar: C.yellow, w: 1 },
      { label: L('Saldo finale', 'Solde final'), value: fmt(a.closing, a.currency), bg: C.band, fg: C.navy, bar: C.navy, w: 1 },
      { label: a.unverified ? L('Da verificare', 'À vérifier') : L('Movimenti', 'Mouvements'), value: a.unverified ? `${a.unverified} ${L('su', 'sur')} ${a.lines.length}` : String(a.lines.length),
        bg: a.unverified ? C.yellowBg : C.soft, fg: a.unverified ? C.amberInk : C.ink, bar: a.unverified ? C.yellow : C.faint, w: 0.8 },
    ]);
    const cols: Col[] = [
      { key: 'n', h: L('N.', 'N°'), w: 20, center: true }, { key: 'd', h: L('Data', 'Date'), w: 46, center: true }, { key: 'r', h: L('Rif.', 'Réf.'), w: 72, nowrap: true },
      { key: 'ds', h: L('Descrizione · controparte', 'Description · tiers'), w: 0 }, { key: 'v', h: L('Voce · progetto', 'Poste · projet'), w: 140 },
      { key: 'g', h: L('Giustificativo', 'Justificatif'), w: 66 },
      { key: 'i', h: `${L('Entrate', 'Recettes')} (${a.currency})`, w: 60, num: true }, { key: 'u', h: `${L('Uscite', 'Dépenses')} (${a.currency})`, w: 60, num: true },
      { key: 's', h: `${L('Saldo', 'Solde')} (${a.currency})`, w: 66, num: true },
      ...(mga ? [{ key: 'e', h: L('In euro', 'En euros'), w: 52, num: true }] : []),
      { key: 'st', h: L('Stato', 'Statut'), w: 54, center: true },
    ];
    cols[3]!.w = W - cols.reduce((s, c) => s + c.w, 0);
    tableHead(cols);
    const blank = (n: number) => Array.from({ length: n }, () => ({ t: '' }));
    row(cols, [{ t: '' }, { t: '' }, { t: '' }, { t: `${L('Saldo iniziale al', 'Solde initial au')} ${dmy(data.period.from)}`, bold: true, color: C.navy }, ...blank(4),
      { t: fmt(a.opening, a.currency) === '–' ? '0' : fmt(a.opening, a.currency), bold: true, color: C.navy }, ...blank(cols.length - 9)], { bg: C.band, cont, minH: 18, rule: C.line });
    if (!a.lines.length) row(cols, [{ t: '' }, { t: '' }, { t: '' }, { t: L('Nessun movimento nel periodo.', 'Aucun mouvement sur la période.'), color: C.muted }, ...blank(cols.length - 4)], { cont, minH: 20 });
    for (const l of a.lines) {
      const doc = l.docs || (l.noDoc ? `${L('Senza', 'Sans')}: ${l.noDoc}` : '–');
      row(cols, [
        { t: String(l.n), color: C.muted }, { t: dmy(l.date) }, { t: l.ref, color: C.muted },
        { t: l.reversal ? `${l.description} (${L('storno', 'extourne')})` : l.description, sub: l.party || undefined },
        { t: l.code ? `${l.code} · ${l.voce}` : l.voce, sub: l.project || undefined },
        { t: doc, color: l.docs ? C.ink : C.muted },
        { t: l.inflow ? fmt(l.inflow, a.currency) : '', color: C.green, bg: C.aquaTint }, { t: l.outflow ? fmt(l.outflow, a.currency) : '', bg: C.yellowTint },
        { t: fmt(l.balance, a.currency) === '–' ? '0' : fmt(l.balance, a.currency), bold: true, color: l.balance < -0.004 ? C.red : C.ink },
        ...(mga ? [{ t: l.eur === null ? '' : fmt(l.eur, 'EUR'), color: C.muted }] : []),
        { t: l.status === 'verified' ? L('Verificato', 'Vérifié') : L('Da verificare', 'À vérifier'),
          chip: l.status === 'verified' ? { bg: C.aquaBg, fg: C.green } : { bg: C.yellowBg, fg: C.amberInk } },
      ], { cont });
    }
    page.drawLine({ start: { x: M, y }, end: { x: M + W, y }, thickness: 1.2, color: C.navy });
    row(cols, [{ t: '' }, { t: '' }, { t: '' }, { t: L('Totale del periodo', 'Total de la période'), bold: true, color: C.navy }, ...blank(2),
      { t: fmt(a.inflow, a.currency), bold: true, color: C.navy }, { t: fmt(a.outflow, a.currency), bold: true, color: C.navy }, ...blank(cols.length - 8)], { bg: C.band, cont, minH: 19, rule: C.band });
    row(cols, [{ t: '' }, { t: '' }, { t: '' }, { t: `${L('Saldo finale al', 'Solde final au')} ${dmy(data.period.to)}`, bold: true, color: C.white }, ...blank(4),
      { t: fmt(a.closing, a.currency) === '–' ? '0' : fmt(a.closing, a.currency), bold: true, color: C.white },
      ...(mga ? [{ t: a.closingEur === null ? '' : fmt(a.closingEur, 'EUR'), bold: true, color: C.white }] : []), { t: '' }], { bg: C.navy, cont, minH: 21, size: 8.5, rule: C.navy });
    notes([base, ...(mga ? [`${L('In euro: controvalore al cambio registrato su ogni movimento.', 'En euros : contre-valeur au taux enregistré sur chaque mouvement.')}${a.closingEur !== null && fxNote ? ` ${fxNote}` : ''}`] : [])], cont);
    signatures(cont);
  });

  // numeri di pagina e piede
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    page = p;
    page.drawLine({ start: { x: M, y: 30 }, end: { x: M + W, y: 30 }, thickness: 0.5, color: C.line });
    text(`${org.name}  ·  ${L('Prima nota di cassa e banca', 'Brouillard de caisse et de banque')}  ·  ${pnDates(data.period)}`, M, 19, { size: 7.5, color: C.muted });
    right(`${L('Pagina', 'Page')} ${i + 1} ${L('di', 'sur')} ${pages.length}`, M + W, 19, { size: 7.5, color: C.muted });
  });
  return pdf.save();
}
