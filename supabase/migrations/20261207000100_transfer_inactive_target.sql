-- Un giroconto non può avere come destinazione un conto disattivato (prima si controllava solo il conto di partenza).
create or replace function app.movements_validate()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare a public.accounts; ta public.accounts; c public.categories; v_org uuid;
begin
  if new.account_id is not null then
    select * into a from public.accounts where id = new.account_id;
    if a.org_id <> new.org_id then perform app.fail('invalid', 'conto di un altro ente'); end if;
    if a.currency <> new.currency then
      perform app.fail('currency_mismatch', format('il conto %s è in %s, il movimento in %s', a.code, a.currency, new.currency));
    end if;
    if not a.active and (tg_op = 'INSERT' or new.account_id is distinct from old.account_id) then
      perform app.fail('invalid', 'conto disattivato');
    end if;
  end if;

  if new.kind = 'transfer' then
    select * into ta from public.accounts where id = new.to_account_id;
    if ta.org_id <> new.org_id then perform app.fail('invalid', 'conto di destinazione di un altro ente'); end if;
    if not ta.active and (tg_op = 'INSERT' or new.to_account_id is distinct from old.to_account_id) then
      perform app.fail('invalid', 'conto di destinazione disattivato');
    end if;
    if ta.currency = a.currency and new.to_amount <> new.amount then
      perform app.fail('invalid', 'giroconto nella stessa valuta: importo uscito e importo entrato devono coincidere');
    end if;
  end if;

  if new.category_id is not null then
    select * into c from public.categories where id = new.category_id;
    if c.org_id <> new.org_id then perform app.fail('invalid', 'categoria di un altro ente'); end if;
    if (new.kind = 'expense' and c.direction <> 'out') or (new.kind = 'income' and c.direction <> 'in') then
      perform app.fail('invalid', format('il codice %s non è un codice di %s', c.code,
                                         case new.kind when 'expense' then 'uscita' else 'entrata' end));
    end if;
    if not c.active and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id) then
      perform app.fail('invalid', 'codice contabile disattivato');
    end if;
  end if;

  foreach v_org in array array[
      (select p.org_id from public.projects p where p.id = new.project_id),
      (select g.org_id from public.grants g where g.id = new.grant_id),
      (select x.org_id from public.counterparties x where x.id = new.counterparty_id),
      (select m.org_id from public.payment_methods m where m.id = new.payment_method_id)] loop
    if v_org is not null and v_org <> new.org_id then perform app.fail('invalid', 'riferimento di un altro ente'); end if;
  end loop;

  if new.op_date > current_date + 60 then perform app.fail('invalid', 'data operazione troppo nel futuro'); end if;
  return new;
end $function$;
