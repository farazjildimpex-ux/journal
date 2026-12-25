-- Storyboard: change log and documents linked to a conversation. Already applied to the live database; kept here for reference.
-- what changed on a document, for the storyboard. Written by triggers; a failure here can never stop a save.
create table if not exists public.doc_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  tbl text not null,
  doc uuid not null,
  changes jsonb not null
);
create index if not exists doc_events_doc on public.doc_events (doc, at desc);
create index if not exists doc_events_at on public.doc_events (at desc);
alter table public.doc_events enable row level security;
create policy "doc_events_read" on public.doc_events for select to authenticated using (true);
revoke insert, update, delete, truncate on public.doc_events from anon, authenticated;

create or replace function public.log_doc_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o jsonb := to_jsonb(old); n jsonb := to_jsonb(new); k text; c jsonb := '{}'::jsonb; e public.doc_events%rowtype;
begin
  foreach k in array array['status','contract_no','contract_date','buyer_name','supplier_name','article','description','color','quantity','price','currency','selection','size','substance','delivery_date','delivery_schedule','destination','payment_terms','sample_number','due_date','notes','invoice_number','invoice_date','invoice_value','price_adjustment','debit_note_no','debit_note_date','commissioning']
  loop
    if n ? k and (n->k) is distinct from (o->k) and coalesce(nullif(n->>k,''),'-') <> coalesce(nullif(o->>k,''),'-') then
      c := c || jsonb_build_object(k, jsonb_build_array(left(coalesce(o->>k,''),160), left(coalesce(n->>k,''),160)));
    end if;
  end loop;
  if c <> '{}'::jsonb then
    -- several saves within half an hour are one change
    select * into e from public.doc_events where doc = new.id and at > now() - interval '30 minutes' order by at desc limit 1;
    if found then
      for k in select jsonb_object_keys(c) loop
        if e.changes ? k then c := jsonb_set(c, array[k,'0'], e.changes->k->0); end if;
      end loop;
      update public.doc_events set changes = e.changes || c, at = now() where id = e.id;
    else
      insert into public.doc_events (tbl, doc, changes) values (tg_table_name, new.id, c);
    end if;
  end if;
  return null;
exception when others then
  return null;
end $$;
revoke all on function public.log_doc_change() from public, anon, authenticated;

create trigger log_change after update on public.contracts for each row execute function public.log_doc_change();
create trigger log_change after update on public.samples for each row execute function public.log_doc_change();
create trigger log_change after update on public.invoices for each row execute function public.log_doc_change();
create trigger log_change after update on public.debit_notes for each row execute function public.log_doc_change();

-- documents he adds to, or takes out of, a conversation
create table if not exists public.story_links (
  thread uuid not null,
  doc uuid not null,
  keep boolean not null default true,
  user_id uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (thread, doc)
);
alter table public.story_links enable row level security;
create policy "story_links_signed_in" on public.story_links for all to authenticated using (true) with check (true);
