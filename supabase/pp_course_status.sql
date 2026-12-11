-- =====================================================================
-- สถานะผลการเรียนรายวิชา (ขั้นที่ 3 ของการล็อกผลการเรียน)
-- รันไฟล์นี้ใน Supabase SQL Editor ได้เลย (รันซ้ำได้) ต้องรัน pp_roles.sql ก่อน
-- สถานะ: draft กำลังกรอก → submitted ส่งแล้ว รอวิชาการ → checked ตรวจแล้ว รอ ผอ. → approved อนุมัติแล้ว
--        (edit_requested / reopened ใช้ในขั้นขอแก้หลังอนุมัติ)
-- เปลี่ยนสถานะได้ทางฟังก์ชัน pp_submit / pp_withdraw / pp_check / pp_return / pp_approve เท่านั้น
-- ฟังก์ชันตรวจสิทธิ์ของขั้นนั้นทุกครั้ง · ขั้นนี้ยังไม่ล็อกการแก้คะแนน
-- วิชาที่ไม่มีแถวในตาราง = กำลังกรอก
-- =====================================================================
create table if not exists public.pp_course_status (
  course_id    uuid primary key references public.courses(id) on delete cascade,
  status       text not null default 'draft'
               check (status in ('draft', 'submitted', 'checked', 'approved', 'edit_requested', 'reopened')),
  reopened     boolean not null default false,  -- เปิดให้แก้จากคำขอแก้ (ส่งกลับ/ถอน แล้วกลับไปที่ reopened)
  submitted_by uuid, submitted_at timestamptz,
  checked_by   uuid, checked_at   timestamptz,
  approved_by  uuid, approved_at  timestamptz,
  on_behalf    boolean not null default false,  -- วิชาการอนุมัติแทนตามที่ ผอ. ลงนาม
  last_reason  text,                            -- เหตุผลที่ถูกส่งกลับครั้งล่าสุด
  last_by      uuid,
  snapshot     jsonb,                           -- ภาพผลการเรียนตอนอนุมัติ (ใช้ในขั้นถัดไป)
  updated_at   timestamptz not null default now()
);
comment on table public.pp_course_status is 'สถานะผลการเรียนรายวิชา (เปลี่ยนได้ทางฟังก์ชัน pp_* เท่านั้น)';

-- ประวัติขั้นตอน: ส่ง ถอน ผ่าน ส่งกลับ อนุมัติ (ไม่มี foreign key: ลบวิชาแล้วประวัติยังอยู่)
create table if not exists public.pp_approval_events (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid,
  course_id   uuid not null,
  action      text not null check (action in ('submit', 'withdraw', 'check', 'return', 'approve',
                                              'request_edit', 'allow_edit', 'deny_edit', 'admin_unlock')),
  from_status text,
  to_status   text,
  reason      text,
  on_behalf   boolean not null default false
);
create index if not exists pp_approval_events_course on public.pp_approval_events (course_id, id desc);
comment on table public.pp_approval_events is 'ประวัติขั้นตอนส่ง/ตรวจ/อนุมัติผลการเรียน (เพิ่มได้ทางฟังก์ชัน pp_* เท่านั้น)';

alter table public.pp_course_status enable row level security;
drop policy if exists pp_course_status_read on public.pp_course_status;
create policy pp_course_status_read on public.pp_course_status for select using (public.is_staff());
revoke insert, update, delete, truncate on public.pp_course_status from public, anon, authenticated;

alter table public.pp_approval_events enable row level security;
drop policy if exists pp_approval_events_read on public.pp_approval_events;
create policy pp_approval_events_read on public.pp_approval_events for select
  using (public.is_admin() or public.is_academic() or public.is_director() or public.teaches(course_id));
revoke insert, update, delete, truncate on public.pp_approval_events from public, anon, authenticated;

-- ชื่อสถานะภาษาไทย (ใช้ในข้อความแจ้งเตือน)
create or replace function public.pp_status_label(s text) returns text
language sql immutable set search_path = public as $$
  select case s when 'draft' then 'กำลังกรอก' when 'submitted' then 'ส่งแล้ว รอวิชาการ' when 'checked' then 'ตรวจแล้ว รอ ผอ.'
                when 'approved' then 'อนุมัติแล้ว' when 'edit_requested' then 'ขอแก้ไข รอพิจารณา' when 'reopened' then 'เปิดให้แก้' else s end
$$;

-- ตัวช่วยภายใน: อ่านสถานะปัจจุบัน (ล็อกแถวกันกดพร้อมกัน) แล้วเปลี่ยน + บันทึกประวัติ
create or replace function public.pp_move(p_course uuid, p_action text, p_from text[], p_to text,
                                          p_reason text default null, p_on_behalf boolean default false,
                                          p_snapshot jsonb default null)
returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
declare cur public.pp_course_status; old_st text; dest text; me uuid := auth.uid();
begin
  if me is null then raise exception 'ต้องเข้าสู่ระบบก่อน'; end if;
  if not exists (select 1 from public.courses where id = p_course) then raise exception 'ไม่พบวิชานี้'; end if;
  insert into public.pp_course_status (course_id) values (p_course) on conflict (course_id) do nothing;
  select * into cur from public.pp_course_status where course_id = p_course for update;
  if not (cur.status = any (p_from)) then
    raise exception 'ทำขั้นนี้ไม่ได้ เพราะสถานะของวิชาเปลี่ยนไปแล้ว (ตอนนี้: %)', public.pp_status_label(cur.status);
  end if;
  old_st := cur.status;
  -- ส่งกลับ/ถอน: กลับไปกำลังกรอก หรือเปิดให้แก้ ถ้ามาจากคำขอแก้
  dest := case when p_to = 'back' then case when cur.reopened then 'reopened' else 'draft' end else p_to end;
  update public.pp_course_status set
    status       = dest,
    submitted_by = case when p_action = 'submit' then me else submitted_by end,
    submitted_at = case when p_action = 'submit' then now() else submitted_at end,
    checked_by   = case when p_action = 'check' then me when p_action = 'submit' then null else checked_by end,
    checked_at   = case when p_action = 'check' then now() when p_action = 'submit' then null else checked_at end,
    approved_by  = case when p_action = 'approve' then me when p_action = 'submit' then null else approved_by end,
    approved_at  = case when p_action = 'approve' then now() when p_action = 'submit' then null else approved_at end,
    on_behalf    = case when p_action = 'approve' then p_on_behalf when p_action = 'submit' then false else on_behalf end,
    snapshot     = case when p_action = 'approve' then p_snapshot else snapshot end,
    reopened     = case when p_action = 'approve' then false else reopened end,
    last_reason  = case when p_action = 'return' then p_reason when p_action = 'submit' then null else last_reason end,
    last_by      = me,
    updated_at   = now()
  where course_id = p_course
  returning * into cur;
  insert into public.pp_approval_events (actor, course_id, action, from_status, to_status, reason, on_behalf)
    values (me, p_course, p_action, old_st, dest, p_reason, p_on_behalf);
  return cur;
end $$;
revoke execute on function public.pp_move(uuid, text, text[], text, text, boolean, jsonb) from public, anon, authenticated;

-- ครูผู้สอน (หรือผู้ดูแลระบบ): ส่งผล
create or replace function public.pp_submit(p_course uuid) returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.teaches(p_course)) then raise exception 'ส่งผลได้เฉพาะครูผู้สอนวิชานี้'; end if;
  return public.pp_move(p_course, 'submit', array['draft', 'reopened'], 'submitted');
end $$;

-- ครูผู้สอน (หรือผู้ดูแลระบบ): ถอนการส่ง ก่อนวิชาการตรวจ
create or replace function public.pp_withdraw(p_course uuid) returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.teaches(p_course)) then raise exception 'ถอนการส่งได้เฉพาะครูผู้สอนวิชานี้'; end if;
  return public.pp_move(p_course, 'withdraw', array['submitted'], 'back');
end $$;

-- วิชาการ: ผ่าน
create or replace function public.pp_check(p_course uuid) returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_academic() then raise exception 'ตรวจผลได้เฉพาะวิชาการ'; end if;
  return public.pp_move(p_course, 'check', array['submitted'], 'checked');
end $$;

-- วิชาการ (ตอนรอตรวจ) หรือ ผอ. (ตอนรอ ผอ.): ส่งกลับพร้อมเหตุผล
create or replace function public.pp_return(p_course uuid, p_reason text) returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
declare st text;
begin
  if coalesce(btrim(p_reason), '') = '' then raise exception 'ต้องเขียนเหตุผลที่ส่งกลับ'; end if;
  select status into st from public.pp_course_status where course_id = p_course;
  if st = 'submitted' and not public.is_academic() then raise exception 'ส่งกลับได้เฉพาะวิชาการ'; end if;
  if st = 'checked' and not public.is_director() then raise exception 'ส่งกลับได้เฉพาะ ผอ.'; end if;
  return public.pp_move(p_course, 'return', array['submitted', 'checked'], 'back', btrim(p_reason));
end $$;

-- ผอ.: อนุมัติ · วิชาการอนุมัติแทนได้เมื่อ ผอ. ลงนามในเอกสารแล้ว (บันทึกว่าทำแทน)
create or replace function public.pp_approve(p_course uuid, p_on_behalf boolean default false, p_snapshot jsonb default null)
returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
begin
  if p_on_behalf then
    if not public.is_academic() then raise exception 'อนุมัติแทน ผอ. ได้เฉพาะวิชาการ'; end if;
  elsif not public.is_director() then raise exception 'อนุมัติได้เฉพาะ ผอ.';
  end if;
  return public.pp_move(p_course, 'approve', array['checked'], 'approved', null, p_on_behalf, p_snapshot);
end $$;

revoke execute on function public.pp_submit(uuid), public.pp_withdraw(uuid), public.pp_check(uuid),
  public.pp_return(uuid, text), public.pp_approve(uuid, boolean, jsonb) from public, anon;
grant execute on function public.pp_submit(uuid), public.pp_withdraw(uuid), public.pp_check(uuid),
  public.pp_return(uuid, text), public.pp_approve(uuid, boolean, jsonb) to authenticated;
