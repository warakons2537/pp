-- =====================================================================
-- ประวัติการแก้คะแนน (ขั้นที่ 2 ของการล็อกผลการเรียน)
-- รันไฟล์นี้ใน Supabase SQL Editor ได้เลย (รันซ้ำได้) ต้องรัน pp_roles.sql ก่อน
-- บันทึกอัตโนมัติทุกทางที่เขียนข้อมูล (หน้าคะแนน นำเข้าไฟล์ ตัวชี้วัดกลาง): ใครแก้ เมื่อไร ค่าเดิม → ค่าใหม่
-- ขั้นนี้ยังไม่ล็อกอะไร · ประวัติเพิ่มได้ทาง trigger เท่านั้น ไม่มีใครแก้หรือลบผ่านแอปได้ (รวมผู้ดูแลระบบ)
-- ไม่มี foreign key: ลบวิชา/ช่อง/นักเรียนแล้วประวัติยังอยู่
-- =====================================================================
create table if not exists public.pp_change_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid,                -- ผู้แก้ (ว่าง = รันจาก SQL Editor)
  course_id  uuid not null,
  student_id uuid,                -- ว่าง = เปลี่ยนที่ตัววิชา/ช่องคะแนน
  item_id    uuid,
  item_title text,                -- ชื่อช่องตอนที่แก้ (ช่องอาจถูกลบภายหลัง)
  field      text not null check (field in ('score', 'passed', 'special', 'ms_waived', 'max_score', 'item_add', 'item_del', 'ratio')),
  old_value  text,
  new_value  text
);
create index if not exists pp_change_log_course on public.pp_change_log (course_id, id desc);
comment on table public.pp_change_log is 'ประวัติการแก้คะแนน ร/มส คะแนนเต็ม ช่องคะแนน และสัดส่วน (เพิ่มได้ทาง trigger เท่านั้น)';

alter table public.pp_change_log enable row level security;
drop policy if exists pp_change_log_read on public.pp_change_log;
create policy pp_change_log_read on public.pp_change_log for select
  using (public.is_admin() or public.is_academic() or public.is_director() or public.teaches(course_id));
revoke insert, update, delete, truncate on public.pp_change_log from public, anon, authenticated;

-- ชื่อช่องที่แสดงในประวัติ: ตัวชี้วัดใช้รหัส ช่องคะแนนใช้ชื่อช่อง
create or replace function public.pp_item_label(it public.assessment_items) returns text
language sql immutable set search_path = public as $$
  select case when it.kind = 'indicator' then coalesce(nullif(it.code, ''), it.title) else coalesce(nullif(it.title, ''), it.code) end
$$;

-- คะแนนรายช่อง และ ผ/มผ
create or replace function public.pp_log_item_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.item_scores; n public.item_scores; it public.assessment_items;
begin
  if tg_op <> 'INSERT' then o := old; end if;
  if tg_op <> 'DELETE' then n := new; end if;
  select * into it from public.assessment_items where id = coalesce(n.item_id, o.item_id);
  if not found then return null; end if;            -- ช่องถูกลบไปพร้อมกัน (บันทึกไว้ที่การลบช่องแล้ว)
  if o.score is distinct from n.score then
    insert into public.pp_change_log (actor, course_id, student_id, item_id, item_title, field, old_value, new_value)
      values (auth.uid(), it.course_id, coalesce(n.student_id, o.student_id), it.id, public.pp_item_label(it), 'score', o.score::text, n.score::text);
  end if;
  if o.passed is distinct from n.passed then
    insert into public.pp_change_log (actor, course_id, student_id, item_id, item_title, field, old_value, new_value)
      values (auth.uid(), it.course_id, coalesce(n.student_id, o.student_id), it.id, public.pp_item_label(it), 'passed', o.passed::text, n.passed::text);
  end if;
  return null;
end $$;

-- เพิ่ม/ลบช่อง และคะแนนเต็ม
create or replace function public.pp_log_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.pp_change_log (actor, course_id, item_id, item_title, field, new_value)
      values (auth.uid(), new.course_id, new.id, public.pp_item_label(new), 'item_add', new.max_score::text);
  elsif tg_op = 'DELETE' then
    insert into public.pp_change_log (actor, course_id, item_id, item_title, field, old_value)
      values (auth.uid(), old.course_id, old.id, public.pp_item_label(old), 'item_del', old.max_score::text);
  elsif old.max_score is distinct from new.max_score then
    insert into public.pp_change_log (actor, course_id, item_id, item_title, field, old_value, new_value)
      values (auth.uid(), new.course_id, new.id, public.pp_item_label(new), 'max_score', old.max_score::text, new.max_score::text);
  end if;
  return null;
end $$;

-- สัดส่วนระหว่างภาค:ปลายภาค
create or replace function public.pp_log_course() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (old.midterm_ratio, old.final_ratio) is distinct from (new.midterm_ratio, new.final_ratio) then
    insert into public.pp_change_log (actor, course_id, field, old_value, new_value)
      values (auth.uid(), new.id, 'ratio', old.midterm_ratio || ':' || old.final_ratio, new.midterm_ratio || ':' || new.final_ratio);
  end if;
  return null;
end $$;

-- ร / มส และยกเว้น มส (หมายเหตุไม่บันทึก เพราะไม่กระทบเกรด)
create or replace function public.pp_log_result() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.course_results; n public.course_results;
begin
  if tg_op <> 'INSERT' then o := old; end if;
  if tg_op <> 'DELETE' then n := new; end if;
  if not exists (select 1 from public.courses where id = coalesce(n.course_id, o.course_id)) then return null; end if;
  if o.special is distinct from n.special then
    insert into public.pp_change_log (actor, course_id, student_id, field, old_value, new_value)
      values (auth.uid(), coalesce(n.course_id, o.course_id), coalesce(n.student_id, o.student_id), 'special', o.special, n.special);
  end if;
  if coalesce(o.ms_waived, false) is distinct from coalesce(n.ms_waived, false) then
    insert into public.pp_change_log (actor, course_id, student_id, field, old_value, new_value)
      values (auth.uid(), coalesce(n.course_id, o.course_id), coalesce(n.student_id, o.student_id), 'ms_waived', coalesce(o.ms_waived, false)::text, coalesce(n.ms_waived, false)::text);
  end if;
  return null;
end $$;

revoke all on function public.pp_log_item_score() from public, anon, authenticated;
revoke all on function public.pp_log_item() from public, anon, authenticated;
revoke all on function public.pp_log_course() from public, anon, authenticated;
revoke all on function public.pp_log_result() from public, anon, authenticated;

drop trigger if exists pp_log on public.item_scores;
create trigger pp_log after insert or update or delete on public.item_scores
  for each row execute function public.pp_log_item_score();
drop trigger if exists pp_log on public.assessment_items;
create trigger pp_log after insert or update or delete on public.assessment_items
  for each row execute function public.pp_log_item();
drop trigger if exists pp_log on public.courses;
create trigger pp_log after update on public.courses
  for each row execute function public.pp_log_course();
drop trigger if exists pp_log on public.course_results;
create trigger pp_log after insert or update or delete on public.course_results
  for each row execute function public.pp_log_result();
