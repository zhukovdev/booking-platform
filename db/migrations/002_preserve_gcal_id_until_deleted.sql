-- ============================================================================
-- 002_preserve_gcal_id_until_deleted.sql
-- Сохраняет google_event_id в таблице bookings при переводе заявки в cancelled,
-- чтобы ID события очищался в БД только после подтверждённого удаления
-- в Google Calendar API (HTTP 200 / 204 / 404 / 410).
-- ============================================================================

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

  if v_active > 0 then
    update bookings b
    set status = 'cancelled',
        cancelled_at = coalesce(b.cancelled_at, now()),
        cancelled_by = coalesce(p_actor, b.cancelled_by)
    where coalesce(b.group_id, b.id) = v_group_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'code', case when v_active = 0 then 'already_cancelled' else 'cancelled' end,
    'group_id', v_group_id,
    'was_confirmed', v_confirmed > 0,
    'google_event_ids', to_jsonb(v_event_ids)
  );
end;
$$;
