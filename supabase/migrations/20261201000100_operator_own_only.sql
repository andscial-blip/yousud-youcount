-- 1/12/2026 — Operatore: solo le proprie spese e i propri contanti (scelta del committente).
-- Prima l'operatore vedeva anche i movimenti registrati (non in bozza) dei progetti a cui è assegnato e i saldi di tutti i conti.
-- Ora vede: i movimenti inseriti da lui, e quelli che toccano un conto anticipo di una richiesta fatta da lui o a suo nome
-- (la consegna dei contanti, le spese fatte con quell'anticipo). Responsabili, amministratori e sola lettura: invariato.
-- Documenti, giustificativi collegati e autocertificazioni seguono i movimenti (le loro regole passano da movements).

drop policy movements_select on public.movements;
create policy movements_select on public.movements for select to authenticated using (
  org_id = (select app.me_org()) and (
       (select app.has_role('super_admin','admin','responsabile'))
    or ((select app.has_role('read_only')) and status <> 'draft')
    or ((select app.has_role('operator')) and (
          created_by = (select auth.uid())
       or (status <> 'draft' and exists (
            select 1 from public.advance_requests r
            where (r.requested_by = (select auth.uid()) or r.beneficiary_id = (select auth.uid()))
              and (r.account_id = movements.account_id or r.account_id = movements.to_account_id)))))));

-- Saldi: l'operatore riceve solo quelli dei propri conti anticipo.
CREATE OR REPLACE FUNCTION public.account_balances(p_at date DEFAULT CURRENT_DATE)
 RETURNS TABLE(account_id uuid, code text, name_it text, name_fr text, currency character, kind text, location text, opening_balance numeric, movements_in numeric, movements_out numeric, balance numeric, unverified integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with flows as (
    select m.account_id as acc,
           case when m.kind = 'income' then m.amount * m.sign else 0 end as fin,
           case when m.kind in ('expense', 'transfer') then m.amount * m.sign else 0 end as fout,
           (m.status = 'recorded')::int as unv
    from public.movements m
    where m.org_id = app.me_org() and m.status <> 'draft' and m.op_date <= p_at
    union all
    select m.to_account_id, m.to_amount * m.sign, 0, (m.status = 'recorded')::int
    from public.movements m
    where m.org_id = app.me_org() and m.status <> 'draft' and m.kind = 'transfer' and m.op_date <= p_at
  )
  select a.id, a.code, a.name_it, a.name_fr, a.currency, a.kind, a.location, a.opening_balance,
         coalesce(sum(f.fin), 0), coalesce(sum(f.fout), 0),
         a.opening_balance + coalesce(sum(f.fin), 0) - coalesce(sum(f.fout), 0),
         coalesce(sum(f.unv), 0)::int
  from public.accounts a
  left join flows f on f.acc = a.id
  where a.org_id = app.me_org() and app.me_role() is not null
    -- operatore: solo i conti anticipo delle richieste fatte da lui o a suo nome (i propri contanti), mai le casse dell'ente
    and (app.me_role()::text <> 'operator' or exists (
      select 1 from public.advance_requests r
      where r.account_id = a.id and (r.requested_by = (select auth.uid()) or r.beneficiary_id = (select auth.uid()))))
  group by a.id
  order by a.sort, a.code
$function$;
