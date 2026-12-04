import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { normLang } from '@/lib/i18n';
import { orgYear } from '@/lib/today';
import { loadOrg } from '@/lib/org';
import { loadPrimaNota } from '@/lib/prima-nota';
import { primaNotaXlsx } from '@/lib/prima-nota-xlsx';
import { primaNotaPdf } from '@/lib/prima-nota-pdf';

// Prima nota in Excel o PDF, con i permessi dell'utente collegato (l'operatore riceve solo i propri anticipi).
// /api/v1/prima-nota?anno=2026&mese=2&conto=<uuid>&formato=xlsx|pdf
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: 'non autenticato' }, { status: 401 });
  const { data: me } = await supabase.from('profiles').select('lang, active').eq('id', auth.user.id).maybeSingle();
  if (!me?.active) return NextResponse.json({ error: 'account non attivo' }, { status: 403 });
  const lang = normLang(me.lang) === 'fr' ? 'fr' : 'it';
  const sp = req.nextUrl.searchParams;
  const year = Number(sp.get('anno')) || orgYear();
  const mese = Number(sp.get('mese'));
  const month = mese >= 1 && mese <= 12 ? mese : null;
  const account = sp.get('conto');
  try {
    const [data, org] = await Promise.all([loadPrimaNota(supabase, { year, month, account, lang }), loadOrg(supabase)]);
    const one = account && data.accounts.length === 1 ? `-${data.accounts[0]!.name}` : '';
    const base = `${lang === 'fr' ? 'brouillard' : 'prima-nota'}-${year}${month ? `-${String(month).padStart(2, '0')}` : ''}${one}`
      .normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').toLowerCase();
    if (sp.get('formato') === 'pdf') {
      const bytes = await primaNotaPdf(data, org, lang);
      return new NextResponse(Buffer.from(bytes), { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${base}.pdf"`, 'cache-control': 'no-store' } });
    }
    const buf = await primaNotaXlsx(data, org, lang);
    return new NextResponse(buf, { headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${base}.xlsx"`, 'cache-control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
