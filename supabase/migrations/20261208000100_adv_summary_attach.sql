-- 8/12: il riepilogo anticipi (dichiarazione DIC, modello «adv») si allega a tutti i giroconti che elenca,
-- non solo al movimento da cui è stato aperto. Solo giroconti dello stesso ente verso un conto anticipi.
-- L'inserimento in movement_documents è consentito anche sui movimenti verificati (il blocco riguarda solo la rimozione).
create or replace function public.issued_doc_attach(p_id uuid, p_document_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_d public.issued_docs; v_m public.movements; v_mid uuid;
begin
  if app.me_role() is null or app.has_role('read_only') then perform app.fail('forbidden'); end if;
  select * into v_d from public.issued_docs where id = p_id and org_id = app.me_org() for update;
  if not found or v_d.status <> 'issued' then perform app.fail('invalid', 'documento non emesso'); end if;
  if not exists (select 1 from public.documents d where d.id = p_document_id and d.org_id = v_d.org_id) then perform app.fail('not_found', 'file'); end if;
  if v_d.document_id is not null and v_d.document_id <> p_document_id then perform app.fail('invalid', 'PDF già allegato'); end if;
  update public.issued_docs set document_id = p_document_id, updated_at = now() where id = p_id returning * into v_d;
  if v_d.movement_id is not null then
    select * into v_m from public.movements where id = v_d.movement_id;
    if app.can_see_movement(v_m) then
      insert into public.movement_documents(movement_id, document_id, org_id, created_by)
      values (v_d.movement_id, p_document_id, v_d.org_id, auth.uid()) on conflict do nothing;
    end if;
  end if;
  if v_d.type = 'DIC' and v_d.data->>'tpl' = 'adv' and jsonb_typeof(v_d.data->'mov_ids') = 'array' then
    for v_mid in select (jsonb_array_elements_text(v_d.data->'mov_ids'))::uuid loop
      select * into v_m from public.movements mm where mm.id = v_mid and mm.org_id = v_d.org_id and mm.kind = 'transfer'
        and exists (select 1 from public.accounts a where a.id = mm.to_account_id and a.kind = 'advance');
      if found and app.can_see_movement(v_m) then
        insert into public.movement_documents(movement_id, document_id, org_id, created_by)
        values (v_mid, p_document_id, v_d.org_id, auth.uid()) on conflict do nothing;
      end if;
    end loop;
  end if;
  return to_jsonb(v_d);
end $$;
