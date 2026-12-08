-- «Giustificativo mancante» esteso alle entrate (08/12): contributi (E201), sponsorizzazioni (E404), 5x1000 (E105),
-- lasciti (E106), vendite (E304) e ogni entrata in contanti, senza file allegato né documento emesso.
create or replace function public.doc_missing(m public.movements)
returns boolean language sql stable set search_path = '' as $$
  select m.reverses_id is null
     and not exists (select 1 from public.movements r where r.reverses_id = m.id)
     and not exists (select 1 from public.movement_documents d where d.movement_id = m.id)
     and case
       when m.kind = 'expense' then
         coalesce((select c.code from public.categories c where c.id = m.category_id), '') not in ('901', '902', '904', '806')
       when m.kind = 'income' then
         not exists (select 1 from public.issued_docs i where i.movement_id = m.id and i.status <> 'cancelled')
         and (coalesce((select c.code from public.categories c where c.id = m.category_id), '') in ('E105', 'E106', 'E201', 'E404', 'E304')
              or exists (select 1 from public.accounts a where a.id = m.account_id and a.kind = 'cash'))
       else false
     end
$$;
