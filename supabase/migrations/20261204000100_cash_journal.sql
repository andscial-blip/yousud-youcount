-- 4/12/2026 — Prima nota di cassa e banca.
-- Per ogni conto del periodo: il saldo all'inizio (riga 'open') e ogni movimento che lo tocca (riga 'mov'), in ordine di data,
-- con l'importo nella valuta del conto (positivo = entra) e il controvalore in euro registrato sul movimento.
-- Bozze escluse: in prima nota vanno i movimenti registrati (da verificare) e quelli verificati, con il loro stato.
-- I giroconti compaiono su entrambi i conti. Stessi saldi di account_balances (saldo iniziale del conto + tutti i movimenti).
-- Chi vede cosa: responsabili, amministratori e sola lettura tutti i conti; l'operatore solo i propri conti anticipo
-- (come account_balances, scelta del 1/12).

create or replace function public.cash_journal(p_from date, p_to date, p_accounts uuid[] default null)
returns table (account_id uuid, row_kind text, movement_id uuid, side text, ref text, op_date date, doc_date date, description text,
               kind public.mov_kind, status public.mov_status, amount numeric, amount_eur numeric, fx_rate numeric, currency character,
               category_code text, category_it text, category_fr text, project_name text, counterparty_name text,
               other_it text, other_fr text, docs text, doc_count integer, no_doc_reason text, is_reversal boolean)
language sql stable security definer set search_path = '' as $$
  with acc as (
    select a.id, a.opening_balance, a.currency
    from public.accounts a
    where a.org_id = app.me_org() and app.me_role() is not null
      and p_from is not null and p_to is not null and p_from <= p_to
      and (p_accounts is null or a.id = any(p_accounts))
      and (app.me_role()::text <> 'operator' or exists (
        select 1 from public.advance_requests r
        where r.account_id = a.id and (r.requested_by = (select auth.uid()) or r.beneficiary_id = (select auth.uid()))))
  ), legs as (
    select l.acc, m.id, l.side, m.ref, m.op_date, m.doc_date, m.description, m.kind, m.status, m.fx_rate,
           app.leg_amount(m, l.side) as amt,
           case when l.side = 'to' or m.kind = 'income' then 1 else -1 end * m.sign * m.amount_eur as eur,
           m.category_id, m.project_id, m.counterparty_id, m.no_doc_reason, m.reverses_id,
           case when l.side = 'from' then m.to_account_id else m.account_id end as other
    from public.movements m
    cross join lateral (values ('from', m.account_id), ('to', m.to_account_id)) as l(side, acc)
    where m.org_id = app.me_org() and m.status <> 'draft' and m.op_date <= p_to
      and (l.side = 'from' or m.kind = 'transfer')
      and l.acc in (select id from acc)
  )
  select a.id, 'open', null::uuid, null, null, p_from, null::date, null,
         null::public.mov_kind, null::public.mov_status,
         a.opening_balance + coalesce((select sum(g.amt) from legs g where g.acc = a.id and g.op_date < p_from), 0),
         null::numeric, null::numeric, a.currency, null, null, null, null, null, null, null, null, 0, null, false
  from acc a
  union all
  select g.acc, 'mov', g.id, g.side, g.ref, g.op_date, g.doc_date, g.description, g.kind, g.status, g.amt, g.eur,
         case when g.side = 'from' then g.fx_rate end, (select a2.currency from acc a2 where a2.id = g.acc),
         c.code, c.name_it, c.name_fr, p.name, cp.name, o.name_it, o.name_fr,
         (select string_agg(coalesce(nullif(d.doc_number, ''), d.file_name, '–'), ', ' order by md.created_at)
            from public.movement_documents md join public.documents d on d.id = md.document_id where md.movement_id = g.id),
         (select count(*)::int from public.movement_documents md where md.movement_id = g.id),
         g.no_doc_reason, g.reverses_id is not null
  from legs g
  left join public.categories c on c.id = g.category_id
  left join public.projects p on p.id = g.project_id
  left join public.counterparties cp on cp.id = g.counterparty_id
  left join public.accounts o on o.id = g.other
  where g.op_date >= p_from
  order by 1, 2 desc, 6, 5, 4
$$;

revoke all on function public.cash_journal(date, date, uuid[]) from public, anon;
grant execute on function public.cash_journal(date, date, uuid[]) to authenticated;
