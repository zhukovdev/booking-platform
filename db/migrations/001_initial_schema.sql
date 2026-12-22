-- ============================================================================
-- 001_initial_schema.sql — Чистая схема PostgreSQL 16 для «Площадка»
-- Без зависимостей от Supabase / PostgREST / RLS-ролей и без демо-данных.
-- Примечание: gen_random_uuid() встроена в ядро PostgreSQL 13+ (pgcrypto не нужен).
-- ============================================================================

-- 1. Заявки на бронирование залов
create table if not exists bookings (
  id text primary key,
  group_id text not null,
  source text not null default 'site' check (source in ('site', 'manual')),
  hall_id text not null,
  date text not null,
  start_time text not null,
  hours integer not null check (hours > 0),
  guests integer not null default 18 check (guests > 0),
  seating text not null,
  addons_json jsonb not null default '[]'::jsonb,
  print_items_json jsonb not null default '[]'::jsonb,
  payer_type text not null default 'individual' check (payer_type in ('individual', 'company')),
  inn text,
  company_name text,
  customer_name text not null,
  customer_phone text not null,
  contact_method text not null default 'telegram' check (contact_method in ('telegram', 'whatsapp', 'call')),
  total_rub integer not null check (total_rub >= 0),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled')),
  event_slug text,
  google_event_id text,
  confirmed_at timestamptz,
  confirmed_by text,
  cancelled_at timestamptz,
  cancelled_by text,
  created_at timestamptz not null default now()
);

create index if not exists idx_bookings_hall_date
  on bookings (hall_id, date, status);

create index if not exists idx_bookings_group_id
  on bookings (group_id);

create index if not exists idx_bookings_status_date
  on bookings (status, date);

create index if not exists idx_bookings_created_at
  on bookings (created_at desc);

create unique index if not exists uq_bookings_confirmed_hall_date_start
  on bookings (hall_id, date, start_time)
  where status = 'confirmed';

-- 1a. Маппинг интервала брони в сеты (morning 09–14, day 14–19, evening 19–23)
create or replace function booking_row_set_ids(p_start_time text, p_hours numeric)
returns text[]
language sql
immutable
as $$
  select coalesce(
    array_remove(
      array[
        case when t.s < 14 and t.s + p_hours > 9  then 'morning' end,
        case when t.s < 19 and t.s + p_hours > 14 then 'day' end,
        case when t.s < 23 and t.s + p_hours > 19 then 'evening' end
      ],
      null
    ),
    '{}'::text[]
  )
  from (
    select split_part(p_start_time, ':', 1)::numeric
         + coalesce(nullif(split_part(p_start_time, ':', 2), ''), '0')::numeric / 60 as s
  ) t
$$;

-- 1b. Таблица слотов броней и частичный UNIQUE-замок для confirmed
create table if not exists booking_slots (
  booking_id text not null references bookings(id) on delete cascade,
  hall_id text not null,
  date text not null,
  set_id text not null check (set_id in ('morning', 'day', 'evening')),
  status text not null check (status in ('pending', 'confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  primary key (booking_id, set_id)
);

create unique index if not exists uq_booking_slots_confirmed_hall_date_set
  on booking_slots (hall_id, date, set_id)
  where status = 'confirmed';

create index if not exists idx_booking_slots_hall_date
  on booking_slots (hall_id, date);

create or replace function sync_booking_slots()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE'
     and new.status is not distinct from old.status
     and new.hall_id = old.hall_id
     and new.date = old.date
     and new.start_time = old.start_time
     and new.hours = old.hours then
    return new;
  end if;

  delete from booking_slots where booking_id = new.id;

  if new.status in ('pending', 'confirmed', 'cancelled') then
    insert into booking_slots (booking_id, hall_id, date, set_id, status)
    select new.id, new.hall_id, new.date, s.set_id, new.status
    from unnest(booking_row_set_ids(new.start_time, new.hours)) as s(set_id);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_bookings_sync_slots on bookings;
create trigger trg_bookings_sync_slots
  after insert or update of status, hall_id, date, start_time, hours
  on bookings
  for each row
  execute function sync_booking_slots();

-- 2. Ручные часовые блокировки слотов администратором
create table if not exists manual_blocks (
  id bigint generated always as identity primary key,
  hall_id text not null,
  date text not null,
  start_hour integer not null,
  end_hour integer not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_manual_blocks_hall_date
  on manual_blocks (hall_id, date);

-- 3. Несекретные настройки площадки (без хранения токенов/ключей)
create table if not exists settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- 4. Журнал сформированных коммерческих предложений (КП)
create table if not exists proposal_logs (
  id uuid primary key default gen_random_uuid(),
  hall_id text not null,
  event_date text not null,
  start_time text not null,
  hours integer not null,
  guests integer not null,
  seating text not null,
  addons_json jsonb not null default '[]'::jsonb,
  print_items_json jsonb not null default '[]'::jsonb,
  payer_type text not null default 'individual',
  inn text,
  company_name text,
  total_rub integer not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_proposal_logs_created_at
  on proposal_logs (created_at desc);

-- 5. Публичные страницы-приглашения для гостей арендатора (/event/[slug])
create table if not exists guest_events (
  slug text primary key,
  booking_id text references bookings(id) on delete set null,
  title text not null,
  hall_id text not null,
  event_date text not null,
  start_time text not null,
  end_time text not null,
  organizer_note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_guest_events_booking_id
  on guest_events (booking_id);

-- 6. Персональные VIP-предложения от площадки (/offer/[slug])
create table if not exists vip_offers (
  slug text primary key,
  client_name text not null,
  hall_id text not null,
  duration_label text not null,
  custom_price_rub integer not null,
  comment text,
  valid_until text not null,
  status text not null default 'sent' check (status in ('sent', 'accepted')),
  client_contact text,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_vip_offers_created_at
  on vip_offers (created_at desc);

-- 7. Атомарное транзакционное подтверждение и отмена групп сетов заявки
create or replace function confirm_booking_group(
  p_group_id text,
  p_actor text default null
)
returns jsonb
language plpgsql
as $$
declare
  v_group_id text;
  v_total int;
  v_pending int;
  v_cancelled int;
  v_conflict record;
  v_block record;
  v_now timestamptz := now();
begin
  select coalesce(b.group_id, b.id)
    into v_group_id
  from bookings b
  where b.group_id = p_group_id or b.id = p_group_id
  order by b.id
  limit 1;

  if v_group_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  perform 1
  from bookings b
  where coalesce(b.group_id, b.id) = v_group_id
  for update;

  select count(*),
         count(*) filter (where b.status = 'pending'),
         count(*) filter (where b.status = 'cancelled')
    into v_total, v_pending, v_cancelled
  from bookings b
  where coalesce(b.group_id, b.id) = v_group_id;

  if v_total = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_cancelled > 0 then
    return jsonb_build_object('ok', false, 'code', 'cancelled', 'group_id', v_group_id);
  end if;

  if v_pending = 0 then
    return jsonb_build_object('ok', true, 'code', 'already_confirmed', 'group_id', v_group_id);
  end if;

  select coalesce(o.group_id, o.id) as conflict_group_id,
         w.hall_id, w.date, w.set_id
    into v_conflict
  from (
    select b.hall_id, b.date,
           unnest(booking_row_set_ids(b.start_time, b.hours)) as set_id
    from bookings b
    where coalesce(b.group_id, b.id) = v_group_id
      and b.status = 'pending'
  ) w
  join booking_slots s
    on s.hall_id = w.hall_id and s.date = w.date and s.set_id = w.set_id
   and s.status = 'confirmed'
  join bookings o on o.id = s.booking_id
  where coalesce(o.group_id, o.id) <> v_group_id
  order by w.date, w.set_id
  limit 1;

  if found then
    return jsonb_build_object(
      'ok', false,
      'code', 'conflict',
      'group_id', v_group_id,
      'conflict_kind', 'booking',
      'conflict_group_id', v_conflict.conflict_group_id,
      'hall_id', v_conflict.hall_id,
      'date', v_conflict.date,
      'set_id', v_conflict.set_id
    );
  end if;

  select m.id as block_id, w.hall_id, w.date, w.set_id
    into v_block
  from (
    select b.hall_id, b.date,
           unnest(booking_row_set_ids(b.start_time, b.hours)) as set_id
    from bookings b
    where coalesce(b.group_id, b.id) = v_group_id
      and b.status = 'pending'
  ) w
  join manual_blocks m
    on m.hall_id = w.hall_id and m.date = w.date
   and m.start_hour < (case w.set_id when 'morning' then 14 when 'day' then 19 else 23 end)
   and m.end_hour   > (case w.set_id when 'morning' then 9  when 'day' then 14 else 19 end)
  limit 1;

  if found then
    return jsonb_build_object(
      'ok', false,
      'code', 'conflict',
      'group_id', v_group_id,
      'conflict_kind', 'manual_block',
      'conflict_group_id', 'блокировка #' || v_block.block_id,
      'hall_id', v_block.hall_id,
      'date', v_block.date,
      'set_id', v_block.set_id
    );
  end if;

  begin
    update bookings b
    set status = 'confirmed',
        confirmed_at = v_now,
        confirmed_by = p_actor,
        cancelled_at = null,
        cancelled_by = null
    where coalesce(b.group_id, b.id) = v_group_id
      and b.status = 'pending';
  exception when unique_violation then
    select coalesce(o.group_id, o.id) as conflict_group_id,
           w.hall_id, w.date, w.set_id
      into v_conflict
    from (
      select b.hall_id, b.date,
             unnest(booking_row_set_ids(b.start_time, b.hours)) as set_id
      from bookings b
      where coalesce(b.group_id, b.id) = v_group_id
    ) w
    join booking_slots s
      on s.hall_id = w.hall_id and s.date = w.date and s.set_id = w.set_id
     and s.status = 'confirmed'
    join bookings o on o.id = s.booking_id
    where coalesce(o.group_id, o.id) <> v_group_id
    limit 1;

    return jsonb_build_object(
      'ok', false,
      'code', 'conflict',
      'group_id', v_group_id,
      'conflict_kind', 'race',
      'conflict_group_id', v_conflict.conflict_group_id,
      'hall_id', v_conflict.hall_id,
      'date', v_conflict.date,
      'set_id', v_conflict.set_id
    );
  end;

  return jsonb_build_object(
    'ok', true,
    'code', 'confirmed',
    'group_id', v_group_id,
    'confirmed_at', v_now
  );
end;
$$;

create or replace function cancel_booking_group(
  p_group_id text,
  p_actor text default null
)
returns jsonb
language plpgsql
as $$
declare
  v_group_id text;
  v_total int;
  v_active int;
  v_confirmed int;
  v_event_ids text[];
begin
  select coalesce(b.group_id, b.id)
    into v_group_id
  from bookings b
  where b.group_id = p_group_id or b.id = p_group_id
  order by b.id
  limit 1;

  if v_group_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  perform 1
  from bookings b
  where coalesce(b.group_id, b.id) = v_group_id
  for update;

  select count(*),
         count(*) filter (where b.status <> 'cancelled'),
         count(*) filter (where b.status = 'confirmed'),
         coalesce(
           array_agg(b.google_event_id) filter (where b.google_event_id is not null and b.google_event_id <> ''),
           '{}'::text[]
         )
    into v_total, v_active, v_confirmed, v_event_ids
  from bookings b
  where coalesce(b.group_id, b.id) = v_group_id;

  if v_total = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_active = 0 and cardinality(v_event_ids) = 0 then
    return jsonb_build_object(
      'ok', true,
      'code', 'already_cancelled',
      'group_id', v_group_id,
      'google_event_ids', '[]'::jsonb
    );
  end if;

  update bookings b
  set status = 'cancelled',
      google_event_id = null,
      cancelled_at = coalesce(b.cancelled_at, now()),
      cancelled_by = coalesce(p_actor, b.cancelled_by)
  where coalesce(b.group_id, b.id) = v_group_id;

  return jsonb_build_object(
    'ok', true,
    'code', case when v_active = 0 then 'already_cancelled' else 'cancelled' end,
    'group_id', v_group_id,
    'was_confirmed', v_confirmed > 0,
    'google_event_ids', to_jsonb(v_event_ids)
  );
end;
$$;

-- 8. Базовая несекретная настройка витрины
insert into settings (key, value)
values ('enable_print_pack', 'true')
on conflict (key) do nothing;
