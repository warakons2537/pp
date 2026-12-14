-- =====================================================================
-- สถานะผลประจำชั้นรายห้อง และประวัติการแก้ (ขั้นที่ 8 ส่วนที่ 1 ของการล็อกผลการเรียน)
-- รันไฟล์นี้ใน Supabase SQL Editor ได้เลย (รันซ้ำได้) ต้องรัน pp_roles.sql และ pp_course_status.sql ก่อน
-- ผลประจำชั้น = คุณลักษณะ (รวมแบบประเมินละเอียด) อ่านคิดวิเคราะห์ ค่านิยม 12 สมรรถนะ 5 กิจกรรม ความเห็นครู
-- ใช้ขั้นเดียวกับรายวิชา: ครูประจำชั้นส่ง → วิชาการตรวจ → ผอ. อนุมัติ (วิชาการอนุมัติแทน ผอ. ได้)
-- เปลี่ยนสถานะได้ทางฟังก์ชัน pp_room_* เท่านั้น · ห้องที่ไม่มีแถวในตาราง = กำลังกรอก
-- ประวัติการแก้บันทึกอัตโนมัติทุกทาง (หน้าคุณลักษณะ นำเข้าไฟล์) แก้หรือลบไม่ได้
-- ส่วนนี้ยังไม่ล็อกการแก้ (ล็อกในส่วนที่ 2: pp_room_lock.sql)
-- =====================================================================
create table if not exists public.pp_room_status (
  classroom_id uuid not null references public.classrooms(id) on delete cascade,
  term_id      uuid not null references public.terms(id) on delete cascade,
  status       text not null default 'draft'
               check (status in ('draft', 'submitted', 'checked', 'approved', 'edit_requested', 'reopened')),
  reopened     boolean not null default false,
  submitted_by uuid, submitted_at timestamptz,
  checked_by   uuid, checked_at   timestamptz,
  approved_by  uuid, approved_at  timestamptz,
  on_behalf    boolean not null default false,
  last_reason  text,
  last_by      uuid,
  updated_at   timestamptz not null default now(),
  primary key (classroom_id, term_id)
);
comment on table public.pp_room_status is 'สถานะผลประจำชั้นรายห้องรายภาค (เปลี่ยนได้ทางฟังก์ชัน pp_room_* เท่านั้น)';

-- ประวัติขั้นตอน (ไม่มี foreign key: ลบห้องแล้วประวัติยังอยู่)
create table if not exists public.pp_room_events (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  actor        uuid,
  classroom_id uuid not null,
  term_id      uuid not null,
  action       text not null check (action in ('submit', 'withdraw', 'check', 'return', 'approve',
                                               'request_edit', 'allow_edit', 'deny_edit', 'admin_unlock')),
  from_status  text,
  to_status    text,
  reason       text,
  on_behalf    boolean not null default false,
  students     uuid[]
);
create index if not exists pp_room_events_room on public.pp_room_events (classroom_id, term_id, id desc);
comment on table public.pp_room_events is 'ประวัติขั้นตอนส่ง/ตรวจ/อนุมัติผลประจำชั้น (เพิ่มได้ทางฟังก์ชัน pp_room_* เท่านั้น)';

-- ประวัติการแก้ผลประจำชั้น
create table if not exists public.pp_room_change_log (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  actor        uuid,                -- ผู้แก้ (ว่าง = รันจาก SQL Editor)
  classroom_id uuid,                -- ห้องของนักเรียนในปีของภาคนั้น ตอนที่แก้
  term_id      uuid not null,
  student_id   uuid not null,
  field        text not null check (field in ('trait', 'detail', 'activity', 'club', 'comment')),
  item         text,                -- trait: ชนิด.ข้อ (trait8.3) · detail: แบบ รหัส (trait8 1.1.2) · activity: ชนิดกิจกรรม
  old_value    text,
  new_value    text
);
create index if not exists pp_room_change_log_room on public.pp_room_change_log (classroom_id, term_id, id desc);
comment on table public.pp_room_change_log is 'ประวัติการแก้ผลประจำชั้น (เพิ่มได้ทาง trigger เท่านั้น)';

alter table public.pp_room_status enable row level security;
drop policy if exists pp_room_status_read on public.pp_room_status;
create policy pp_room_status_read on public.pp_room_status for select using (public.is_staff());
revoke insert, update, delete, truncate on public.pp_room_status from public, anon, authenticated;

alter table public.pp_room_events enable row level security;
drop policy if exists pp_room_events_read on public.pp_room_events;
create policy pp_room_events_read on public.pp_room_events for select
  using (public.is_admin() or public.is_academic() or public.is_director() or public.is_homeroom_of(classroom_id));
revoke insert, update, delete, truncate on public.pp_room_events from public, anon, authenticated;

alter table public.pp_room_change_log enable row level security;
drop policy if exists pp_room_change_log_read on public.pp_room_change_log;
create policy pp_room_change_log_read on public.pp_room_change_log for select
  using (public.is_admin() or public.is_academic() or public.is_director() or public.is_homeroom_of(classroom_id));
revoke insert, update, delete, truncate on public.pp_room_change_log from public, anon, authenticated;

-- ห้องของนักเรียนในปีการศึกษาของภาคนั้น (อยู่ห้องเดียวก่อน ถ้าย้ายห้องใช้ห้องที่ยังอยู่)
create or replace function public.pp_room_of(p_term uuid, p_student uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select e.classroom_id from public.enrollments e
    join public.classrooms c on c.id = e.classroom_id
    join public.terms t on t.id = p_term and t.academic_year = c.academic_year
   where e.student_id = p_student
   order by (e.status = 'active') desc, e.entered_on desc nulls last
   limit 1
$$;

-- ตัวช่วยภายใน: อ่านสถานะปัจจุบัน (ล็อกแถวกันกดพร้อมกัน) แล้วเปลี่ยน + บันทึกประวัติ
create or replace function public.pp_room_move(p_room uuid, p_term uuid, p_action text, p_from text[], p_to text,
                                               p_reason text default null, p_on_behalf boolean default false)
returns public.pp_room_status
language plpgsql security definer set search_path = public as $$
declare cur public.pp_room_status; old_st text; dest text; me uuid := auth.uid();
begin
  if me is null then raise exception 'ต้องเข้าสู่ระบบก่อน'; end if;
  if not exists (select 1 from public.classrooms c join public.terms t on t.academic_year = c.academic_year
                  where c.id = p_room and t.id = p_term) then raise exception 'ไม่พบห้องนี้ในภาคเรียนนี้'; end if;
  insert into public.pp_room_status (classroom_id, term_id) values (p_room, p_term) on conflict do nothing;
  select * into cur from public.pp_room_status where classroom_id = p_room and term_id = p_term for update;
  if not (cur.status = any (p_from)) then
    raise exception 'ทำขั้นนี้ไม่ได้ เพราะสถานะของห้องเปลี่ยนไปแล้ว (ตอนนี้: %)', public.pp_status_label(cur.status);
  end if;
  old_st := cur.status;
  dest := case when p_to = 'back' then case when cur.reopened then 'reopened' else 'draft' end else p_to end;
  update public.pp_room_status set
    status       = dest,
    submitted_by = case when p_action = 'submit' then me else submitted_by end,
    submitted_at = case when p_action = 'submit' then now() else submitted_at end,
    checked_by   = case when p_action = 'check' then me when p_action = 'submit' then null else checked_by end,
    checked_at   = case when p_action = 'check' then now() when p_action = 'submit' then null else checked_at end,
    approved_by  = case when p_action = 'approve' then me when p_action = 'submit' then null else approved_by end,
    approved_at  = case when p_action = 'approve' then now() when p_action = 'submit' then null else approved_at end,
    on_behalf    = case when p_action = 'approve' then p_on_behalf when p_action = 'submit' then false else on_behalf end,
    reopened     = case when p_action = 'approve' then false else reopened end,
    last_reason  = case when p_action = 'return' then p_reason when p_action = 'submit' then null else last_reason end,
    last_by      = me,
    updated_at   = now()
  where classroom_id = p_room and term_id = p_term
  returning * into cur;
  insert into public.pp_room_events (actor, classroom_id, term_id, action, from_status, to_status, reason, on_behalf)
    values (me, p_room, p_term, p_action, old_st, dest, p_reason, p_on_behalf);
  return cur;
end $$;
revoke execute on function public.pp_room_move(uuid, uuid, text, text[], text, text, boolean) from public, anon, authenticated;

-- ครูประจำชั้น (หรือผู้ดูแลระบบ): ส่งผล
create or replace function public.pp_room_submit(p_room uuid, p_term uuid) returns public.pp_room_status
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.is_homeroom_of(p_room)) then raise exception 'ส่งผลได้เฉพาะครูประจำชั้นห้องนี้'; end if;
  return public.pp_room_move(p_room, p_term, 'submit', array['draft', 'reopened'], 'submitted');
end $$;

-- ครูประจำชั้น (หรือผู้ดูแลระบบ): ถอนการส่ง ก่อนวิชาการตรวจ
create or replace function public.pp_room_withdraw(p_room uuid, p_term uuid) returns public.pp_room_status
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.is_homeroom_of(p_room)) then raise exception 'ถอนการส่งได้เฉพาะครูประจำชั้นห้องนี้'; end if;
  return public.pp_room_move(p_room, p_term, 'withdraw', array['submitted'], 'back');
end $$;

-- วิชาการ: ผ่าน
create or replace function public.pp_room_check(p_room uuid, p_term uuid) returns public.pp_room_status
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_academic() then raise exception 'ตรวจผลได้เฉพาะวิชาการ'; end if;
  return public.pp_room_move(p_room, p_term, 'check', array['submitted'], 'checked');
end $$;

-- วิชาการ (ตอนรอตรวจ) หรือ ผอ. (ตอนรอ ผอ.): ส่งกลับพร้อมเหตุผล
create or replace function public.pp_room_return(p_room uuid, p_term uuid, p_reason text) returns public.pp_room_status
language plpgsql security definer set search_path = public as $$
declare st text;
begin
  if coalesce(btrim(p_reason), '') = '' then raise exception 'ต้องเขียนเหตุผลที่ส่งกลับ'; end if;
  select status into st from public.pp_room_status where classroom_id = p_room and term_id = p_term;
  if st = 'submitted' and not public.is_academic() then raise exception 'ส่งกลับได้เฉพาะวิชาการ'; end if;
  if st = 'checked' and not public.is_director() then raise exception 'ส่งกลับได้เฉพาะ ผอ.'; end if;
  return public.pp_room_move(p_room, p_term, 'return', array['submitted', 'checked'], 'back', btrim(p_reason));
end $$;

-- ผอ.: อนุมัติ · วิชาการอนุมัติแทนได้เมื่อ ผอ. ลงนามในเอกสารแล้ว (บันทึกว่าทำแทน)
create or replace function public.pp_room_approve(p_room uuid, p_term uuid, p_on_behalf boolean default false)
returns public.pp_room_status
language plpgsql security definer set search_path = public as $$
begin
  if p_on_behalf then
    if not public.is_academic() then raise exception 'อนุมัติแทน ผอ. ได้เฉพาะวิชาการ'; end if;
  elsif not public.is_director() then raise exception 'อนุมัติได้เฉพาะ ผอ.';
  end if;
  return public.pp_room_move(p_room, p_term, 'approve', array['checked'], 'approved', null, p_on_behalf);
end $$;

revoke execute on function public.pp_room_submit(uuid, uuid), public.pp_room_withdraw(uuid, uuid), public.pp_room_check(uuid, uuid),
  public.pp_room_return(uuid, uuid, text), public.pp_room_approve(uuid, uuid, boolean) from public, anon;
grant execute on function public.pp_room_submit(uuid, uuid), public.pp_room_withdraw(uuid, uuid), public.pp_room_check(uuid, uuid),
  public.pp_room_return(uuid, uuid, text), public.pp_room_approve(uuid, uuid, boolean) to authenticated;
revoke execute on function public.pp_room_of(uuid, uuid) from public, anon;
grant execute on function public.pp_room_of(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- บันทึกประวัติการแก้ผลประจำชั้น (ทุกทางที่เขียนข้อมูล)
-- ---------------------------------------------------------------------
create or replace function public.pp_room_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; term uuid; sid uuid; room uuid;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  term := coalesce(n ->> 'term_id', o ->> 'term_id')::uuid;
  sid  := coalesce(n ->> 'student_id', o ->> 'student_id')::uuid;
  room := public.pp_room_of(term, sid);
  if tg_table_name = 'trait_scores' then
    if (o ->> 'score') is distinct from (n ->> 'score') then
      insert into public.pp_room_change_log (actor, classroom_id, term_id, student_id, field, item, old_value, new_value)
        values (auth.uid(), room, term, sid, 'trait', coalesce(n ->> 'kind', o ->> 'kind') || '.' || coalesce(n ->> 'item_no', o ->> 'item_no'),
                o ->> 'score', n ->> 'score');
    end if;
  elsif tg_table_name = 'assess_detail' then
    if (o ->> 'score') is distinct from (n ->> 'score') then
      insert into public.pp_room_change_log (actor, classroom_id, term_id, student_id, field, item, old_value, new_value)
        values (auth.uid(), room, term, sid, 'detail', coalesce(n ->> 'form', o ->> 'form') || ' ' || coalesce(n ->> 'code', o ->> 'code'),
                o ->> 'score', n ->> 'score');
    end if;
  elsif tg_table_name = 'activity_results' then
    if (o ->> 'passed') is distinct from (n ->> 'passed') then
      insert into public.pp_room_change_log (actor, classroom_id, term_id, student_id, field, item, old_value, new_value)
        values (auth.uid(), room, term, sid, 'activity', coalesce(n ->> 'activity', o ->> 'activity'), o ->> 'passed', n ->> 'passed');
    end if;
    if (o ->> 'club_name') is distinct from (n ->> 'club_name') then
      insert into public.pp_room_change_log (actor, classroom_id, term_id, student_id, field, item, old_value, new_value)
        values (auth.uid(), room, term, sid, 'club', coalesce(n ->> 'activity', o ->> 'activity'), o ->> 'club_name', n ->> 'club_name');
    end if;
  elsif tg_table_name = 'homeroom_comments' then
    if (o ->> 'comment') is distinct from (n ->> 'comment') then
      insert into public.pp_room_change_log (actor, classroom_id, term_id, student_id, field, old_value, new_value)
        values (auth.uid(), room, term, sid, 'comment', o ->> 'comment', n ->> 'comment');
    end if;
  end if;
  return null;
end $$;
revoke all on function public.pp_room_log() from public, anon, authenticated;

drop trigger if exists pp_room_log on public.trait_scores;
create trigger pp_room_log after insert or update or delete on public.trait_scores
  for each row execute function public.pp_room_log();
drop trigger if exists pp_room_log on public.assess_detail;
create trigger pp_room_log after insert or update or delete on public.assess_detail
  for each row execute function public.pp_room_log();
drop trigger if exists pp_room_log on public.activity_results;
create trigger pp_room_log after insert or update or delete on public.activity_results
  for each row execute function public.pp_room_log();
drop trigger if exists pp_room_log on public.homeroom_comments;
create trigger pp_room_log after insert or update or delete on public.homeroom_comments
  for each row execute function public.pp_room_log();
