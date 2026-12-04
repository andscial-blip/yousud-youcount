import 'server-only';
import ExcelJS from 'exceljs';
import type { Org } from './doc-model';
import { ACC_KIND, pnDates, type PnAccount, type PnData } from './prima-nota';

// Excel della prima nota: un foglio di riepilogo e un foglio per conto, con logo e dati dell'ente,
// i colori di YouCount (blu ardesia, verde acqua, giallo tenue, lilla per il Madagascar), niente corsivo,
// saldi progressivi e totali con formule (così il file resta vivo se lo si filtra o si aggiunge una riga),
// stampa A4 orizzontale su una pagina di larghezza con l'intestazione della tabella ripetuta.

const C = {
  navy: 'FF2E3D52', ink: 'FF18222F', muted: 'FF556275', faint: 'FF8592A3', line: 'FFD6DDE6', line2: 'FFE7EBF0',
  band: 'FFE3EAF4', soft: 'FFF3F5F8', white: 'FFFFFFFF',
  aqua: 'FF5FB8A3', aquaBg: 'FFE2F2ED', aquaTint: 'FFF2FAF7', green: 'FF23735F',
  yellow: 'FFE8BE5A', yellowBg: 'FFFFF3D3', yellowTint: 'FFFFFBF0', amberInk: 'FF7A5A12',
  it: 'FF8FAFD6', itBg: 'FFE8F0FA', mg: 'FFA596E6', mgBg: 'FFEEEBFA', red: 'FFB23B32',
};
const FONT = 'Calibri';
const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = (argb: string): Partial<ExcelJS.Border> => ({ style: 'thin', color: { argb } });
const font = (o: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, color: { argb: C.ink }, ...o });
const NUM = { EUR: '#,##0.00;-#,##0.00;"–"', MGA: '#,##0;-#,##0;"–"' } as const;
const nf = (cur: string) => (cur === 'MGA' ? NUM.MGA : NUM.EUR);
const day = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1, d!)); };
const colL = (n: number) => String.fromCharCode(64 + n);

function sheetName(base: string, used: Set<string>) {
  let s = base.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Conto';
  let k = 2;
  while (used.has(s.toLowerCase())) { const sfx = ` (${k++})`; s = s.slice(0, 31 - sfx.length) + sfx; }
  used.add(s.toLowerCase());
  return s;
}

type Ctx = { wb: ExcelJS.Workbook; org: Org; fr: boolean; data: PnData; logo: number | null };

// intestazione con logo e dati dell'ente (righe 1–4) e fascia del titolo (riga 6), larga `cols` colonne
function header(ctx: Ctx, ws: ExcelJS.Worksheet, cols: number, title: string, info: string, textCol = 3) {
  const { org, fr } = ctx;
  const last = colL(cols);
  ws.getRow(1).height = 24; ws.getRow(2).height = 16; ws.getRow(3).height = 15; ws.getRow(4).height = 15; ws.getRow(5).height = 10;
  if (ctx.logo !== null) ws.addImage(ctx.logo, { tl: { col: 0.15, row: 0.15 }, ext: { width: 74, height: 74 }, editAs: 'oneCell' });
  const put = (r: number, v: string, f: Partial<ExcelJS.Font>) => { ws.mergeCells(`${colL(textCol)}${r}:${last}${r}`); const c = ws.getCell(`${colL(textCol)}${r}`); c.value = v; c.font = f; c.alignment = { vertical: 'middle' }; };
  put(1, org.name, font({ size: 16, bold: true, color: { argb: C.navy } }));
  put(2, [org.address, org.tax_id && `${fr ? 'Code fiscal' : 'Codice fiscale'} ${org.tax_id}`].filter(Boolean).join('   ·   '), font({ size: 10, color: { argb: C.ink } }));
  put(3, org.runts ?? '', font({ size: 9, color: { argb: C.muted } }));
  put(4, [org.email, org.phone, org.web].filter(Boolean).join('   ·   '), font({ size: 9, color: { argb: C.muted } }));
  ws.mergeCells(`A6:${last}6`);
  const t = ws.getCell('A6');
  t.value = title; t.font = font({ size: 14, bold: true, color: { argb: C.white } }); t.fill = fill(C.navy);
  t.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getRow(6).height = 30;
  ws.mergeCells(`A7:${last}7`);
  const i = ws.getCell('A7');
  i.value = info; i.font = font({ size: 9.5, color: { argb: C.muted } }); i.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  i.border = { bottom: thin(C.line) };
  ws.getRow(7).height = 20; ws.getRow(8).height = 8;
}

// riquadri dei numeri chiave (righe 9–10): etichetta piccola sopra, valore grande sotto
function tiles(ws: ExcelJS.Worksheet, items: { from: number; to: number; label: string; value: number | string; fmt?: string; bg: string; fg?: string; bar: string }[]) {
  ws.getRow(9).height = 17; ws.getRow(10).height = 26; ws.getRow(11).height = 10;
  for (const it of items) {
    const a = colL(it.from), b = colL(it.to);
    ws.mergeCells(`${a}9:${b}9`); ws.mergeCells(`${a}10:${b}10`);
    const l = ws.getCell(`${a}9`), v = ws.getCell(`${a}10`);
    l.value = it.label; l.font = font({ size: 9, bold: true, color: { argb: it.fg ? it.fg : C.muted } }); l.alignment = { horizontal: 'left', vertical: 'bottom', indent: 1 };
    v.value = it.value; v.font = font({ size: 15, bold: true, color: { argb: it.fg ?? C.ink } }); v.alignment = { vertical: 'middle', indent: 1, horizontal: 'left' };
    if (it.fmt) v.numFmt = it.fmt;
    // in una cella unita ExcelJS applica lo stile a tutte le celle del gruppo: lo si scrive una volta, sulla prima
    for (const r of [9, 10]) {
      const cell = ws.getCell(r, it.from);
      cell.fill = fill(it.bg);
      cell.border = { top: r === 9 ? { style: 'medium', color: { argb: it.bar } } : undefined,
        left: it.from > 1 ? { style: 'thick', color: { argb: C.white } } : undefined };
    }
  }
}

function headRow(ws: ExcelJS.Worksheet, r: number, heads: string[], numCols: Set<number>, center: Set<number> = new Set()) {
  const row = ws.getRow(r);
  heads.forEach((h, k) => {
    const c = row.getCell(k + 1);
    c.value = h; c.font = font({ size: 9.5, bold: true, color: { argb: C.white } }); c.fill = fill(C.navy);
    const al = center.has(k + 1) ? 'center' : numCols.has(k + 1) ? 'right' : 'left';
    c.alignment = { vertical: 'middle', horizontal: al, wrapText: true, indent: al === 'center' ? 0 : 1 };
    c.border = { left: thin(C.navy), right: thin(C.navy) };
  });
  row.height = 30;
}

// due righe per le firme, simmetriche rispetto al centro del foglio: a sinistra le colonne [a, b], a destra il tratto
// di colonne contiguo che più si avvicina allo specchio di quello di sinistra
function signatures(ws: ExcelJS.Worksheet, r: number, fr: boolean, widths: number[], a: number, b: number) {
  const pos = widths.reduce<number[]>((acc, w) => [...acc, acc[acc.length - 1]! + w], [0]);
  const total = pos[widths.length]!, ms = total - pos[b]!, me = total - pos[a - 1]!;
  let best: [number, number] = [widths.length - (b - a), widths.length], err = Infinity;
  for (let i = 1; i <= widths.length; i++) for (let j = i; j <= widths.length; j++) {
    const e = Math.abs(pos[i - 1]! - ms) + Math.abs(pos[j]! - me);
    if (i > b && e < err) { err = e; best = [i, j]; }
  }
  const spots: [number, number, string][] = [[a, b, fr ? 'Le trésorier' : 'Il tesoriere'], [best[0], best[1], fr ? 'Le président' : 'Il presidente']];
  ws.getRow(r).height = 34;
  for (const [a, b, label] of spots) {
    ws.mergeCells(r + 1, a, r + 1, b);
    const c = ws.getCell(r + 1, a);
    c.value = label; c.font = font({ size: 9.5, color: { argb: C.muted } }); c.alignment = { horizontal: 'center', vertical: 'top' };
    c.border = { top: thin(C.navy) };
  }
}

function pageSetup(ws: ExcelJS.Worksheet, headerRow: number, footer: string) {
  ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.25, footer: 0.3 }, printTitlesRow: `${headerRow}:${headerRow}` };
  ws.headerFooter = { oddFooter: `&L&8&K556275${footer.replace(/&/g, '&&')}&R&8&K556275&P / &N` };
}

function accountSheet(ctx: Ctx, a: PnAccount, name: string) {
  const { wb, fr, data } = ctx;
  const L = (it: string, f: string) => (fr ? f : it);
  const mga = a.currency !== 'EUR';
  const ws = wb.addWorksheet(name, { views: [{ showGridLines: false, zoomScale: 100 }], properties: { tabColor: { argb: a.location === 'MG' ? C.mg : C.it } } });
  // colonne: N., Data, Rif., Descrizione, Voce, Progetto, Controparte, Giustificativo, Entrate, Uscite, Saldo, [Controvalore €], Stato
  const cols: { h: string; w: number; num?: boolean }[] = [
    { h: L('N.', 'N°'), w: 5 }, { h: L('Data', 'Date'), w: 10.5 }, { h: L('Rif.', 'Réf.'), w: 14 }, { h: L('Descrizione', 'Description'), w: 40 },
    { h: L('Voce', 'Poste'), w: 26 }, { h: L('Progetto', 'Projet'), w: 18 }, { h: L('Controparte o conto', 'Tiers ou compte'), w: 22 },
    { h: L('Giustificativo', 'Justificatif'), w: 16 },
    { h: `${L('Entrate', 'Recettes')} (${a.currency})`, w: 14, num: true }, { h: `${L('Uscite', 'Dépenses')} (${a.currency})`, w: 14, num: true },
    { h: `${L('Saldo', 'Solde')} (${a.currency})`, w: 15, num: true },
    ...(mga ? [{ h: L('In euro', 'En euros'), w: 12, num: true }] : []),
    { h: L('Stato', 'Statut'), w: 13 },
  ];
  const N = cols.length, cIn = 9, cOut = 10, cBal = 11, cEur = mga ? 12 : 0, cSt = N;
  ws.columns = cols.map((c) => ({ width: c.w }));
  const kind = ACC_KIND[a.kind]?.[fr ? 1 : 0] ?? L('Conto', 'Compte');
  const where = a.location === 'MG' ? 'Madagascar' : L('Italia', 'Italie');
  header(ctx, ws, N, `${L('PRIMA NOTA', 'BROUILLARD')}  ·  ${a.name.toUpperCase()}`,
    `${L('Periodo', 'Période')} ${pnDates(data.period)}   ·   ${kind}   ·   ${a.currency}   ·   ${where}   ·   ${L('Generata il', 'Générée le')} ${data.generated} ${L('con YouCount', 'avec YouCount')}`);
  const f = nf(a.currency);
  tiles(ws, [
    { from: 1, to: 3, label: L('Saldo iniziale', 'Solde initial'), value: a.opening, fmt: f, bg: C.soft, bar: C.faint },
    { from: 4, to: 4, label: L('Entrate del periodo', 'Recettes de la période'), value: a.inflow, fmt: f, bg: C.aquaBg, fg: C.green, bar: C.aqua },
    { from: 5, to: 6, label: L('Uscite del periodo', 'Dépenses de la période'), value: a.outflow, fmt: f, bg: C.yellowBg, fg: C.amberInk, bar: C.yellow },
    { from: 7, to: 8, label: L('Saldo finale', 'Solde final'), value: a.closing, fmt: f, bg: C.band, fg: C.navy, bar: C.navy },
    { from: 9, to: N, label: a.unverified ? L('Da verificare', 'À vérifier') : L('Movimenti', 'Mouvements'),
      value: a.unverified ? `${a.unverified} ${L('su', 'sur')} ${a.lines.length}` : String(a.lines.length), bg: a.unverified ? C.yellowBg : C.soft, fg: a.unverified ? C.amberInk : C.ink, bar: a.unverified ? C.yellow : C.faint },
  ]);
  const H = 12;
  headRow(ws, H, cols.map((c) => c.h), new Set(cols.map((c, k) => (c.num ? k + 1 : 0)).filter(Boolean)), new Set([1, 2, cSt]));
  const border = (row: ExcelJS.Row, color = C.line2) => { for (let k = 1; k <= N; k++) row.getCell(k).border = { bottom: thin(color) }; };
  // saldo iniziale
  let r = H + 1;
  const open = ws.getRow(r);
  ws.mergeCells(r, 1, r, cBal - 1);
  open.getCell(1).value = `${L('Saldo iniziale al', 'Solde initial au')} ${pnDates(data.period).split(' – ')[0]}`;
  open.getCell(1).font = font({ bold: true, color: { argb: C.navy } }); open.getCell(1).alignment = { horizontal: 'left', indent: 1, vertical: 'middle' };
  open.getCell(cBal).value = a.opening; open.getCell(cBal).numFmt = f; open.getCell(cBal).alignment = { horizontal: 'right', vertical: 'middle', indent: 1 }; open.getCell(cBal).font = font({ bold: true, color: { argb: C.navy } });
  for (let k = 1; k <= N; k++) open.getCell(k).fill = fill(C.band);
  open.height = 20; border(open, C.line);
  const first = r + 1;
  for (const l of a.lines) {
    r++;
    const row = ws.getRow(r);
    const party = l.party;
    const doc = l.docs || (l.noDoc ? `${L('Senza', 'Sans')}: ${l.noDoc}` : '–');
    const vals: (string | number | Date | ExcelJS.CellFormulaValue | null)[] = [
      l.n, day(l.date), l.ref, l.reversal ? `${l.description} (${L('storno', 'extourne')})` : l.description,
      l.code ? `${l.code} · ${l.voce}` : l.voce, l.project || '–', party || '–', doc,
      l.inflow || null, l.outflow || null,
      { formula: `${colL(cBal)}${r - 1}+N(${colL(cIn)}${r})-N(${colL(cOut)}${r})`, result: l.balance },
    ];
    if (mga) vals.push(l.eur);
    vals.push(l.status === 'verified' ? L('Verificato', 'Vérifié') : L('Da verificare', 'À vérifier'));
    vals.forEach((v, k) => { row.getCell(k + 1).value = v as ExcelJS.CellValue; });
    for (let k = 1; k <= N; k++) {
      const c = row.getCell(k);
      c.font = font({ size: 9.5 }); c.alignment = k >= 3 && k <= 8 ? { vertical: 'top', horizontal: 'left', wrapText: k >= 4, indent: 1 } : { vertical: 'top' };
    }
    row.getCell(1).font = font({ size: 9.5, color: { argb: C.muted } }); row.getCell(1).alignment = { vertical: 'top', horizontal: 'center' };
    row.getCell(2).numFmt = 'dd/mm/yyyy'; row.getCell(2).alignment = { vertical: 'top', horizontal: 'center' };
    row.getCell(3).font = font({ size: 9.5, color: { argb: C.muted } }); row.getCell(3).alignment = { vertical: 'top', horizontal: 'left', indent: 1 };
    if (!l.docs) row.getCell(8).font = font({ size: 9, color: { argb: l.noDoc ? C.muted : C.faint } });
    for (const k of [cIn, cOut, cBal]) { row.getCell(k).numFmt = f; row.getCell(k).alignment = { vertical: 'top', horizontal: 'right', indent: 1 }; }
    row.getCell(cIn).fill = fill(C.aquaTint); row.getCell(cIn).font = font({ size: 9.5, color: { argb: C.green } });
    row.getCell(cOut).fill = fill(C.yellowTint);
    row.getCell(cBal).font = font({ size: 9.5, bold: true, color: { argb: l.balance < -0.004 ? C.red : C.ink } });
    if (cEur) { const c = row.getCell(cEur); c.numFmt = NUM.EUR; c.font = font({ size: 9.5, color: { argb: C.muted } }); c.alignment = { vertical: 'top', horizontal: 'right', indent: 1 }; }
    const st = row.getCell(cSt);
    st.font = font({ size: 9, bold: true, color: { argb: l.status === 'verified' ? C.green : C.amberInk } });
    st.fill = fill(l.status === 'verified' ? C.aquaBg : C.yellowBg); st.alignment = { vertical: 'top', horizontal: 'center' };
    // altezza: le colonne che vanno a capo decidono
    // righe di testo di ogni colonna che va a capo (a capo per parole, come Excel; capienza prudente: larghezza meno il rientro)
    const fit = (text: string, w: number) => { const cap = Math.max(4, Math.floor(w * 1.05) - 3); let n = 1, len = 0;
      for (const word of text.split(/\s+/)) { const k = word.length; if (len && len + 1 + k > cap) { n++; len = k; } else len += (len ? 1 : 0) + k; while (len > cap) { n++; len -= cap; } }
      return n; };
    const lines = Math.max(1, ...[3, 4, 5, 6, 7].map((k) => fit(String(vals[k] ?? ''), cols[k]!.w)));
    row.height = Math.max(18, 13 * lines + 5);
    border(row);
  }
  const lastData = r;
  if (!a.lines.length) {
    r++;
    ws.mergeCells(r, 1, r, N);
    const c = ws.getCell(r, 1);
    c.value = L('Nessun movimento nel periodo.', 'Aucun mouvement sur la période.'); c.font = font({ color: { argb: C.muted } }); c.alignment = { horizontal: 'left', indent: 1, vertical: 'middle' };
    ws.getRow(r).height = 22; border(ws.getRow(r));
  }
  // totali e saldo finale
  r++;
  const tot = ws.getRow(r);
  ws.mergeCells(r, 1, r, cIn - 1);
  tot.getCell(1).value = L('Totale del periodo', 'Total de la période');
  const sum = (col: number) => (a.lines.length ? { formula: `SUM(${colL(col)}${first}:${colL(col)}${lastData})`, result: col === cIn ? a.inflow : a.outflow } : 0);
  tot.getCell(cIn).value = sum(cIn); tot.getCell(cOut).value = sum(cOut);
  for (let k = 1; k <= N; k++) {
    const c = tot.getCell(k);
    if (c.isMerged && c.master.address !== c.address) continue;   // lo stile di una cella unita è quello della prima
    c.fill = fill(C.band); c.font = font({ bold: true, color: { argb: C.navy } }); c.border = { top: { style: 'medium', color: { argb: C.navy } } };
    c.alignment = { vertical: 'middle', indent: k === 1 || (k >= cIn && k <= cBal) ? 1 : 0, horizontal: k >= cIn && k <= cBal ? 'right' : 'left' };
  }
  tot.getCell(cIn).numFmt = f; tot.getCell(cOut).numFmt = f; tot.height = 22;
  const totRow = r;
  r++;
  const end = ws.getRow(r);
  ws.mergeCells(r, 1, r, cBal - 1);
  end.getCell(1).value = `${L('Saldo finale al', 'Solde final au')} ${pnDates(data.period).split(' – ')[1]}`;
  end.getCell(cBal).value = { formula: `${colL(cBal)}${H + 1}+${colL(cIn)}${totRow}-${colL(cOut)}${totRow}`, result: a.closing };
  end.getCell(cBal).numFmt = f;
  if (cEur && a.closingEur !== null) { end.getCell(cEur).value = a.closingEur; end.getCell(cEur).numFmt = NUM.EUR; }
  for (let k = 1; k <= N; k++) {
    const c = end.getCell(k);
    if (c.isMerged && c.master.address !== c.address) continue;
    c.fill = fill(C.navy); c.font = font({ size: 11, bold: true, color: { argb: C.white } });
    c.alignment = { vertical: 'middle', indent: 1, horizontal: k >= cBal ? 'right' : 'left' };
  }
  end.height = 24;
  r += 2;
  const notes = [
    L('Comprende i movimenti registrati e quelli verificati; le bozze no. I giroconti compaiono su entrambi i conti, gli storni con il segno opposto all\'originale.',
      'Comprend les mouvements comptabilisés et vérifiés ; pas les brouillons. Les virements internes figurent sur les deux comptes, les extournes avec le signe opposé à l\'original.'),
    L('Le colonne Saldo e i totali sono formule: si aggiornano se si filtra o si corregge una riga.', 'Les colonnes Solde et les totaux sont des formules : ils se mettent à jour si l\'on filtre ou corrige une ligne.'),
    ...(mga ? [L(`Controvalore in euro al cambio registrato su ogni movimento.${a.closingEur !== null && ctx.data.fx ? ` Saldo finale in euro al cambio di ${ctx.data.fx.label} (${ctx.data.fx.rate.toLocaleString('it-IT', { minimumFractionDigits: 2 })} Ar per 1 €).` : ''}`,
      `Contre-valeur en euros au taux enregistré sur chaque mouvement.${a.closingEur !== null && ctx.data.fx ? ` Solde final en euros au taux de ${ctx.data.fx.label} (${ctx.data.fx.rate.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} Ar pour 1 €).` : ''}`)] : []),
  ];
  for (const t of notes) {
    ws.mergeCells(r, 1, r, N);
    const c = ws.getCell(r, 1);
    c.value = t; c.font = font({ size: 9, color: { argb: C.muted } }); c.alignment = { horizontal: 'left', wrapText: true, vertical: 'top', indent: 1 };
    ws.getRow(r).height = 15; r++;
  }
  signatures(ws, r + 1, fr, cols.map((c) => c.w), 4, 4);
  if (a.lines.length) ws.autoFilter = { from: { row: H, column: 1 }, to: { row: lastData, column: N } };
  pageSetup(ws, H, `${ctx.org.name}  ·  ${L('Prima nota', 'Brouillard')}  ·  ${a.name}  ·  ${pnDates(data.period)}`);
}

function summarySheet(ctx: Ctx, names: Map<string, string>) {
  const { wb, fr, data } = ctx;
  const L = (it: string, f: string) => (fr ? f : it);
  const ws = wb.addWorksheet(L('Riepilogo', 'Récapitulatif'), { views: [{ showGridLines: false }], properties: { tabColor: { argb: C.navy } } });
  const cols: { h: string; w: number; num?: boolean }[] = [
    { h: L('Paese', 'Pays'), w: 13 }, { h: L('Conto', 'Compte'), w: 30 }, { h: L('Tipo', 'Type'), w: 14 }, { h: L('Valuta', 'Devise'), w: 9 },
    { h: L('Saldo iniziale', 'Solde initial'), w: 16, num: true }, { h: L('Entrate', 'Recettes'), w: 16, num: true }, { h: L('Uscite', 'Dépenses'), w: 16, num: true },
    { h: L('Saldo finale', 'Solde final'), w: 16, num: true }, { h: L('Saldo finale in euro', 'Solde final en euros'), w: 16, num: true },
    { h: L('Movimenti', 'Mouvements'), w: 12, num: true }, { h: L('Da verificare', 'À vérifier'), w: 13, num: true },
  ];
  const N = cols.length;
  ws.columns = cols.map((c) => ({ width: c.w }));
  header(ctx, ws, N, `${L('PRIMA NOTA DI CASSA E BANCA', 'BROUILLARD DE CAISSE ET DE BANQUE')}  ·  ${data.period.label.toUpperCase()}`,
    `${L('Periodo', 'Période')} ${pnDates(data.period)}   ·   ${L('Importi nella valuta di ogni conto', 'Montants dans la devise de chaque compte')}   ·   ${L('Generata il', 'Générée le')} ${data.generated} ${L('con YouCount', 'avec YouCount')}`, 2);
  const accs = data.accounts;
  const totEur = accs.every((a) => a.closingEur !== null) ? Math.round(accs.reduce((s, a) => s + (a.closingEur ?? 0), 0) * 100) / 100 : null;
  const movs = accs.reduce((s, a) => s + a.lines.length, 0), unv = accs.reduce((s, a) => s + a.unverified, 0);
  tiles(ws, [
    { from: 1, to: 2, label: L('Conti', 'Comptes'), value: String(accs.length), bg: C.soft, bar: C.faint },
    { from: 3, to: 5, label: L('Movimenti del periodo', 'Mouvements de la période'), value: String(movs), bg: C.soft, bar: C.faint },
    { from: 6, to: 7, label: L('Da verificare', 'À vérifier'), value: String(unv), bg: unv ? C.yellowBg : C.aquaBg, fg: unv ? C.amberInk : C.green, bar: unv ? C.yellow : C.aqua },
    { from: 8, to: N, label: L('Saldo complessivo in euro', 'Solde total en euros'), value: totEur ?? '–', fmt: NUM.EUR, bg: C.band, fg: C.navy, bar: C.navy },
  ]);
  const H = 12;
  headRow(ws, H, cols.map((c) => c.h), new Set(cols.map((c, k) => (c.num ? k + 1 : 0)).filter(Boolean)));
  let r = H;
  for (const a of accs) {
    r++;
    const row = ws.getRow(r);
    const f = nf(a.currency);
    const sn = names.get(a.id);
    const mg = a.location === 'MG';
    row.values = [mg ? 'Madagascar' : L('Italia', 'Italie'), sn ? { text: a.name, hyperlink: `#'${sn.replace(/'/g, "''")}'!A1` } : a.name,
      ACC_KIND[a.kind]?.[fr ? 1 : 0] ?? '', a.currency, a.opening, a.inflow, a.outflow, a.closing, a.closingEur ?? '–', a.lines.length, a.unverified || '–'];
    for (let k = 1; k <= N; k++) {
      const c = row.getCell(k);
      const num = cols[k - 1]!.num;
      c.font = font({ size: 10 }); c.alignment = { vertical: 'middle', horizontal: num ? 'right' : 'left', indent: 1 };
      c.border = { bottom: thin(C.line2) };
    }
    const p = row.getCell(1);
    p.fill = fill(mg ? C.mgBg : C.itBg); p.font = font({ size: 9.5, bold: true, color: { argb: C.navy } });
    p.border = { left: { style: 'thick', color: { argb: mg ? C.mg : C.it } }, bottom: thin(C.white) };
    row.getCell(2).font = font({ size: 10, bold: true, color: { argb: C.navy } });
    for (const k of [5, 6, 7, 8]) row.getCell(k).numFmt = f;
    row.getCell(6).font = font({ size: 10, color: { argb: C.green } }); row.getCell(6).fill = fill(C.aquaTint);
    row.getCell(7).fill = fill(C.yellowTint);
    row.getCell(8).font = font({ size: 10, bold: true, color: { argb: a.closing < -0.004 ? C.red : C.ink } });
    row.getCell(9).numFmt = NUM.EUR; row.getCell(9).font = font({ size: 10, color: { argb: C.muted } });
    if (a.unverified) { row.getCell(11).font = font({ size: 10, bold: true, color: { argb: C.amberInk } }); row.getCell(11).fill = fill(C.yellowBg); }
    row.height = 22;
  }
  if (!accs.length) {
    r++;
    ws.mergeCells(r, 1, r, N);
    const c = ws.getCell(r, 1);
    c.value = L('Nessun conto con movimenti o saldo nel periodo.', 'Aucun compte avec mouvements ou solde sur la période.'); c.font = font({ color: { argb: C.muted } }); c.alignment = { horizontal: 'left', indent: 1, vertical: 'middle' };
    ws.getRow(r).height = 22;
  }
  r++;
  const t = ws.getRow(r);
  ws.mergeCells(r, 1, r, 4);
  t.getCell(1).value = L('Totale in euro', 'Total en euros');
  t.getCell(9).value = totEur ?? '–'; t.getCell(9).numFmt = NUM.EUR;
  t.getCell(10).value = movs; t.getCell(11).value = unv || '–';
  for (let k = 1; k <= N; k++) {
    const c = t.getCell(k);
    if (c.isMerged && c.master.address !== c.address) continue;
    c.fill = fill(C.navy); c.font = font({ size: 11, bold: true, color: { argb: C.white } });
    c.alignment = { vertical: 'middle', indent: 1, horizontal: cols[k - 1]!.num ? 'right' : 'left' };
  }
  t.height = 24;
  r += 2;
  const notes = [
    L('Ogni conto ha il suo foglio con tutti i movimenti, il saldo progressivo e i totali: il nome del conto qui sopra porta al suo foglio.',
      'Chaque compte a sa feuille avec tous les mouvements, le solde progressif et les totaux : le nom du compte ci-dessus mène à sa feuille.'),
    L('Comprende i movimenti registrati e quelli verificati; le bozze no. I giroconti compaiono su entrambi i conti.',
      'Comprend les mouvements comptabilisés et vérifiés ; pas les brouillons. Les virements internes figurent sur les deux comptes.'),
    data.fx ? L(`Saldi in ariary convertiti in euro al cambio di ${data.fx.label}: ${data.fx.rate.toLocaleString('it-IT', { minimumFractionDigits: 2 })} Ar per 1 €.`,
      `Soldes en ariary convertis en euros au taux de ${data.fx.label} : ${data.fx.rate.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} Ar pour 1 €.`)
      : L('Manca il tasso di cambio: i saldi in ariary non sono convertiti in euro.', 'Taux de change manquant : les soldes en ariary ne sont pas convertis en euros.'),
  ];
  for (const n of notes) {
    ws.mergeCells(r, 1, r, N);
    const c = ws.getCell(r, 1);
    c.value = n; c.font = font({ size: 9, color: { argb: C.muted } }); c.alignment = { horizontal: 'left', wrapText: true, vertical: 'top', indent: 1 };
    ws.getRow(r).height = 15; r++;
  }
  signatures(ws, r + 1, fr, cols.map((c) => c.w), 2, 2);
  pageSetup(ws, H, `${ctx.org.name}  ·  ${L('Prima nota di cassa e banca', 'Brouillard de caisse et de banque')}  ·  ${pnDates(data.period)}`);
}

export async function primaNotaXlsx(data: PnData, org: Org, lang: 'it' | 'fr'): Promise<ArrayBuffer> {
  const fr = lang === 'fr';
  const wb = new ExcelJS.Workbook();
  wb.creator = 'YouCount'; wb.company = org.name; wb.created = new Date();
  wb.title = `${fr ? 'Brouillard' : 'Prima nota'} ${data.period.label}`;
  let logo: number | null = null;
  if (org.logo) logo = wb.addImage({ base64: org.logo.data, extension: org.logo.mime === 'image/png' ? 'png' : 'jpeg' });
  const ctx: Ctx = { wb, org, fr, data, logo };
  const used = new Set<string>([(fr ? 'Récapitulatif' : 'Riepilogo').toLowerCase()]);
  const names = new Map(data.accounts.map((a) => [a.id, sheetName(a.name, used)]));
  if (data.accounts.length !== 1) summarySheet(ctx, names);
  for (const a of data.accounts) accountSheet(ctx, a, names.get(a.id)!);   // senza conti resta il solo riepilogo, con la riga «nessun conto»
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
