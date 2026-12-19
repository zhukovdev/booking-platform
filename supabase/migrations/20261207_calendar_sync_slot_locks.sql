-- ============================================================================
-- ПЛОЩАДКА — Миграция: синхронизация с Google Календарём + железная защита слотов
-- Supabase Dashboard -> SQL Editor -> вставить целиком -> Run.
-- Скрипт идемпотентный: его можно безопасно запускать повторно.
--
-- Что делает:
--  1) Добавляет в public.bookings поле google_event_id (text, nullable),
--     group_id, source и поля аудита (кто и когда подтвердил / отменил).
--  2) Создаёт таблицу слотов public.booking_slots (зал + дата + сет) с жёстким
--     частичным уникальным индексом:
--       UNIQUE (hall_id, date, set_id) WHERE status = 'confirmed'
--     (плюс частичный уникальный индекс на самой таблице public.bookings),
--     а также триггер синхронизации: любое подтверждение физически блокируется
--     базой при попытке двойной или тройной записи на один слот.
--  3) Добавляет атомарные транзакционные функции confirm_booking_group и
--     cancel_booking_group (проверка всех сетов заявки целиком, возврат номера
--     конфликтующей заявки, идемпотентность и очистка google_event_id при отмене).
-- ============================================================================

-- 1. Новые поля заявок -------------------------------------------------------
alter table public.bookings add column if not exists google_event_id text;
alter table public.bookings add column if not exists group_id text;
alter table public.bookings add column if not exists source text not null default 'site';
alter table public.bookings add column if not exists confirmed_at timestamptz;
alter table public.bookings add column if not exists confirmed_by text;
alter table public.bookings add column if not exists cancelled_at timestamptz;
alter table public.bookings add column if not exists cancelled_by text;

-- Заполняем group_id для существующих заявок: из метки __meta:group:… либо = id
update public.bookings b
set group_id = coalesce(
  (
    select substring(e.value from '^__meta:group:(.+)$')
    from jsonb_array_elements_text(b.addons_json) as e(value)
    where e.value like '__meta:group:%'
    limit 1
  ),
  regexp_replace(b.id, '^([^-]+-[^-]+)-\d+$', '\1')
)
where b.group_id is null or b.group_id = 'SH8';

create index if not exists idx_bookings_group_id on public.bookings (group_id);
create index if not exists idx_bookings_status_date on public.bookings (status, date);

-- 2. Какие сеты покрывает строка заявки (start_time + hours) -----------------
-- Сеты: morning (09–14), day (14–19), evening (19–23).
create or replace function public.booking_row_set_ids(p_start_time text, p_hours numeric)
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

-- 3. Слоты броней + жёсткий частичный уникальный индекс (зал, дата, сет) ------
create table if not exists public.booking_slots (
  booking_id text not null references public.bookings(id) on delete cascade,
  hall_id text not null,
  date text not null,
  set_id text not null check (set_id in ('morning', 'day', 'evening')),
  status text not null check (status in ('pending', 'confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  primary key (booking_id, set_id)
);

-- Главный физический замок от двойных и тройных записей на один сет
create unique index if not exists uq_booking_slots_confirmed_hall_date_set
  on public.booking_slots (hall_id, date, set_id)
  where status = 'confirmed';

-- Дополнительный частичный уникальный индекс непосредственно на bookings
create unique index if not exists uq_bookings_confirmed_hall_date_start
  on public.bookings (hall_id, date, start_time)
  where status = 'confirmed';

create index if not exists idx_booking_slots_hall_date
  on public.booking_slots (hall_id, date);

alter table public.booking_slots enable row level security;
grant all on public.booking_slots to service_role;

-- Перенос уже существующих заявок в booking_slots
insert into public.booking_slots (booking_id, hall_id, date, set_id, status)
select b.id, b.hall_id, b.date, s.set_id, b.status
from public.bookings b
cross join lateral unnest(public.booking_row_set_ids(b.start_time, b.hours)) as s(set_id)
where b.status in ('pending', 'confirmed', 'cancelled')
order by (b.status = 'confirmed') desc, b.confirmed_at nulls last, b.created_at
on conflict do nothing;

-- 4. Триггер: bookings -> booking_slots (единая точка защиты БД) --------------
create or replace function public.sync_booking_slots()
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

  delete from public.booking_slots where booking_id = new.id;

  if new.status in ('pending', 'confirmed', 'cancelled') then
    -- При попытке второго подтверждения того же (hall_id, date, set_id)
    -- PostgreSQL физически выбрасывает unique_violation (23505) и откатывает транзакцию
    insert into public.booking_slots (booking_id, hall_id, date, set_id, status)
    select new.id, new.hall_id, new.date, s.set_id, new.status
    from unnest(public.booking_row_set_ids(new.start_time, new.hours)) as s(set_id);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_bookings_sync_slots on public.bookings;
create trigger trg_bookings_sync_slots
  after insert or update of status, hall_id, date, start_time, hours
  on public.bookings
  for each row
  execute function public.sync_booking_slots();

-- 5. Атомарное подтверждение всей заявки (все сеты целиком или ничего) --------
create or replace function public.confirm_booking_group(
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
  -- Разрешаем передавать как group_id (SH8-123456), так и id подстроки (SH8-123456-1)
  select coalesce(b.group_id, b.id)
    into v_group_id
  from public.bookings b
  where b.group_id = p_group_id or b.id = p_group_id
  order by b.id
  limit 1;

  if v_group_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- Сериализуем параллельные клики по этой заявке
  perform 1
  from public.bookings b
  where coalesce(b.group_id, b.id) = v_group_id
  for update;

  select count(*),
         count(*) filter (where b.status = 'pending'),
         count(*) filter (where b.status = 'cancelled')
    into v_total, v_pending, v_cancelled
  from public.bookings b
  where coalesce(b.group_id, b.id) = v_group_id;

  if v_total = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_cancelled > 0 then
    return jsonb_build_object('ok', false, 'code', 'cancelled', 'group_id', v_group_id);
  end if;

  -- Идемпотентность: повторный клик ничего не дублирует
  if v_pending = 0 then
    return jsonb_build_object('ok', true, 'code', 'already_confirmed', 'group_id', v_group_id);
  end if;

  -- Проверяем ВСЕ сеты заявки целиком против уже подтверждённых броней
  select coalesce(o.group_id, o.id) as conflict_group_id,
         w.hall_id, w.date, w.set_id
    into v_conflict
  from (
    select b.hall_id, b.date,
           unnest(public.booking_row_set_ids(b.start_time, b.hours)) as set_id
    from public.bookings b
    where coalesce(b.group_id, b.id) = v_group_id
      and b.status = 'pending'
  ) w
  join public.booking_slots s
    on s.hall_id = w.hall_id and s.date = w.date and s.set_id = w.set_id
   and s.status = 'confirmed'
  join public.bookings o on o.id = s.booking_id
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

  -- Проверяем против старых ручных блокировок manual_blocks (если есть)
  select m.id as block_id, w.hall_id, w.date, w.set_id
    into v_block
  from (
    select b.hall_id, b.date,
           unnest(public.booking_row_set_ids(b.start_time, b.hours)) as set_id
    from public.bookings b
    where coalesce(b.group_id, b.id) = v_group_id
      and b.status = 'pending'
  ) w
  join public.manual_blocks m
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

  -- Атомарный перевод всех строк заявки в confirmed; параллельную гонку ловит индекс
  begin
    update public.bookings b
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
             unnest(public.booking_row_set_ids(b.start_time, b.hours)) as set_id
      from public.bookings b
      where coalesce(b.group_id, b.id) = v_group_id
    ) w
    join public.booking_slots s
      on s.hall_id = w.hall_id and s.date = w.date and s.set_id = w.set_id
     and s.status = 'confirmed'
    join public.bookings o on o.id = s.booking_id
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

-- 6. Атомарная отмена всей заявки + очистка google_event_id ------------------
create or replace function public.cancel_booking_group(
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
  from public.bookings b
  where b.group_id = p_group_id or b.id = p_group_id
  order by b.id
  limit 1;

  if v_group_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  perform 1
  from public.bookings b
  where coalesce(b.group_id, b.id) = v_group_id
  for update;

  select count(*),
         count(*) filter (where b.status <> 'cancelled'),
         count(*) filter (where b.status = 'confirmed'),
         coalesce(array_agg(b.google_event_id) filter (where b.google_event_id is not null and b.google_event_id <> ''), '{}'::text[])
    into v_total, v_active, v_confirmed, v_event_ids
  from public.bookings b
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

  update public.bookings b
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

-- 7. Права доступа (только серверный service_role) ---------------------------
revoke all on function public.confirm_booking_group(text, text) from public, anon, authenticated;
revoke all on function public.cancel_booking_group(text, text) from public, anon, authenticated;
grant execute on function public.confirm_booking_group(text, text) to service_role;
grant execute on function public.cancel_booking_group(text, text) to service_role;
grant execute on function public.booking_row_set_ids(text, numeric) to service_role;
