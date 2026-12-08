-- «Giustificativo mancante» (08/12): spesa senza alcun file allegato, esclusi gli addebiti della banca e delle
-- piattaforme (901 tenuta conto, 902 commissioni, 904 bollo, 806 commissioni PayPal/Satispay), che sono documentati
-- dall'estratto conto, e gli storni con i movimenti stornati. Campo calcolato filtrabile da PostgREST (?doc_missing=is.true).
create or replace function public.doc_missing(m public.movements)
returns boolean language sql stable set search_path = '' as $$
  select m.kind = 'expense'
     and m.reverses_id is null
     and not exists (select 1 from public.movements r where r.reverses_id = m.id)
     and not exists (select 1 from public.movement_documents d where d.movement_id = m.id)
     and coalesce((select c.code from public.categories c where c.id = m.category_id), '') not in ('901', '902', '904', '806')
$$;
grant execute on function public.doc_missing(public.movements) to authenticated;
