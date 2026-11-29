-- v102: shipment tracking. One row per airway bill (from an invoice) or courier number (from a letter / sample).
-- Only the server (service key) writes; the app reads to show the latest status.
create table if not exists public.ship_track (
  id uuid primary key default gen_random_uuid(),
  src text not null check (src in ('invoice','sample')),
  src_id uuid not null,
  number text not null,
  kind text not null check (kind in ('awb','courier')),
  carrier text,
  status text,               -- transit | arrived | pickup | delivered | returned | cancelled | archive (from Parcels)
  last_state text,           -- latest event, in the carrier's words
  last_place text,
  last_at timestamptz,
  to_place text,             -- destination airport or country
  req_id text,               -- a Parcels request still being worked on
  req_at timestamptz,
  checked_at timestamptz,
  notified text,             -- the furthest stage already sent to the phone
  done boolean not null default false,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (src, src_id, number)
);
alter table public.ship_track enable row level security;
drop policy if exists "ship track read" on public.ship_track;
create policy "ship track read" on public.ship_track for select to authenticated using (true);

-- notifications can be switched off like the other kinds
alter table public.push_prefs add column if not exists ships boolean;
alter table public.push_prefs add column if not exists track_full_at timestamptz;

-- every 30 minutes: the server only asks Parcels again for a shipment after 3 hours, and picks up answers still in progress
select cron.unschedule('track-tick') where exists (select 1 from cron.job where jobname = 'track-tick');
select cron.schedule('track-tick', '7,37 * * * *', $$
  select net.http_post(
    url := 'https://journal-jildimpex.vercel.app/api/track',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', (select secret from public.push_keys where id = 1)),
    body := '{"action":"tick"}'::jsonb,
    timeout_milliseconds := 60000
  )
  where exists (select 1 from public.push_keys where id = 1);
$$);
