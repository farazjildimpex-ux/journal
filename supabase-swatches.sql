-- Leather swatches corrected by hand: a colour, a surface or a finished photo. Already applied; safe to run again.
create table if not exists public.leather_swatches (
  key text primary key,              -- c:COLOUR, a:ARTICLE, d:ARTICLE (no colour named), p:ARTICLE|COLOUR
  id uuid not null default gen_random_uuid() unique,
  label text not null default '',
  hex text, kind text,
  thumb text, img text,              -- finished swatch only, never the phone photo
  user_id uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  constraint leather_swatches_small check (coalesce(length(img),0) <= 120000 and coalesce(length(thumb),0) <= 24000)
);
alter table public.leather_swatches enable row level security;
drop policy if exists "leather_swatches_signed_in" on public.leather_swatches;
create policy "leather_swatches_signed_in" on public.leather_swatches for all to authenticated using (true) with check (true);
