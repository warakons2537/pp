-- =====================================================================
-- ล็อกผลการเรียน (ขั้นที่ 5 ของการล็อกผลการเรียน)
-- รันไฟล์นี้ใน Supabase SQL Editor ได้เลย (รันซ้ำได้) ต้องรัน pp_course_status.sql ก่อน
-- วิชาที่ส่งแล้ว / ตรวจแล้ว / อนุมัติแล้ว / ขอแก้ไข = ล็อก แก้ไม่ได้ทุกคน รวมผู้ดูแลระบบ:
--   คะแนนรายช่อง ผ/มผ ช่องคะแนน สัดส่วนระหว่างภาค:ปลายภาค ร/มส/ยกเว้น มส (หมายเหตุแก้ได้)
--   และการเช็กชื่อรายคาบของวิชานั้น · ลบวิชา หรือลบนักเรียนที่มีคะแนนในวิชาที่ล็อกไม่ได้
-- เปลี่ยนวิธีปัดเศษคะแนนไม่ได้ ถ้าภาคเรียนปัจจุบันมีวิชาที่อนุมัติแล้ว
-- ผู้ดูแลระบบปลดล็อกฉุกเฉินได้ทางฟังก์ชัน pp_admin_unlock (ต้องเขียนเหตุผล บันทึกในประวัติ แจ้ง ผอ.)
-- งานใน SQL Editor (ไม่ได้เข้าสู่ระบบผ่านแอป) ไม่ถูกล็อก
-- =====================================================================

-- วิชานี้ถูกล็อกอยู่หรือไม่
create or replace function public.pp_is_locked(p_course uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pp_course_status
                 where course_id = p_course and status in ('submitted', 'checked', 'approved', 'edit_requested'))
$$;

-- หยุดการแก้ข้อมูลของวิชาที่ล็อก (ข้อความบอกชื่อวิชาและสถานะ)
create or replace function public.pp_lock_stop(p_course uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare st text; label text;
begin
  select s.status, coalesce(sj.code || ' ', '') || coalesce(sj.name, '') || coalesce(' ' || cl.level || '/' || cl.room, '')
    into st, label
    from public.pp_course_status s
    left join public.courses c on c.id = s.course_id
    left join public.subjects sj on sj.id = c.subject_id
    left join public.classrooms cl on cl.id = c.classroom_id
   where s.course_id = p_course;
  raise exception 'วิชา % ล็อกอยู่ (%) แก้ไม่ได้ ถ้าต้องแก้ ให้ถอนการส่ง ขอให้ส่งกลับ หรือให้ผู้ดูแลระบบปลดล็อก',
    nullif(btrim(label), ''), public.pp_status_label(st)
    using errcode = 'P0001';
end $$;

create or replace function public.pp_lock_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare c_new uuid; c_old uuid;
begin
  if auth.uid() is null then return coalesce(new, old); end if;   -- SQL Editor / งานระบบ
  if tg_table_name = 'item_scores' then
    if tg_op <> 'DELETE' then select course_id into c_new from public.assessment_items where id = new.item_id; end if;
    if tg_op <> 'INSERT' then select course_id into c_old from public.assessment_items where id = old.item_id; end if;
  elsif tg_table_name = 'course_results' then
    -- หมายเหตุแก้ได้ · ร/มส/ยกเว้น มส แก้ไม่ได้
    if tg_op = 'UPDATE' and new.special is not distinct from old.special
       and new.ms_waived is not distinct from old.ms_waived then return new; end if;
    if tg_op = 'INSERT' and new.special is null and not coalesce(new.ms_waived, false) then return new; end if;
    if tg_op = 'DELETE' and old.special is null and not coalesce(old.ms_waived, false) then return old; end if;
    if tg_op <> 'DELETE' then c_new := new.course_id; end if;
    if tg_op <> 'INSERT' then c_old := old.course_id; end if;
  elsif tg_table_name = 'courses' then
    if tg_op = 'UPDATE' then
      if new.midterm_ratio is not distinct from old.midterm_ratio
         and new.final_ratio is not distinct from old.final_ratio then return new; end if;
      c_old := old.id;
    else
      c_old := old.id;                                             -- ลบวิชา
    end if;
  else                                                             -- assessment_items, period_attendance
    if tg_op <> 'DELETE' then c_new := new.course_id; end if;
    if tg_op <> 'INSERT' then c_old := old.course_id; end if;
  end if;
  if c_new is not null and public.pp_is_locked(c_new) then perform public.pp_lock_stop(c_new); end if;
  if c_old is not null and c_old is distinct from c_new and public.pp_is_locked(c_old) then perform public.pp_lock_stop(c_old); end if;
  return coalesce(new, old);
end $$;

drop trigger if exists pp_lock on public.item_scores;
create trigger pp_lock before insert or update or delete on public.item_scores
  for each row execute function public.pp_lock_guard();
drop trigger if exists pp_lock on public.assessment_items;
create trigger pp_lock before insert or update or delete on public.assessment_items
  for each row execute function public.pp_lock_guard();
drop trigger if exists pp_lock on public.course_results;
create trigger pp_lock before insert or update or delete on public.course_results
  for each row execute function public.pp_lock_guard();
drop trigger if exists pp_lock on public.period_attendance;
create trigger pp_lock before insert or update or delete on public.period_attendance
  for each row execute function public.pp_lock_guard();
drop trigger if exists pp_lock on public.courses;
create trigger pp_lock before update or delete on public.courses
  for each row execute function public.pp_lock_guard();

-- วิธีปัดเศษคะแนน: เปลี่ยนไม่ได้ ถ้าภาคเรียนปัจจุบันมีวิชาที่อนุมัติแล้ว (หรือขอแก้หลังอนุมัติ)
create or replace function public.pp_rounding_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null or new.score_rounding is not distinct from old.score_rounding then return new; end if;
  select count(*) into n
    from public.pp_course_status s join public.courses c on c.id = s.course_id join public.terms t on t.id = c.term_id
   where t.is_current and s.status in ('approved', 'edit_requested');
  if n > 0 then
    raise exception 'เปลี่ยนวิธีปัดเศษไม่ได้ เพราะภาคเรียนปัจจุบันมีวิชาที่อนุมัติแล้ว % วิชา (เกรดที่อนุมัติจะเปลี่ยนตาม)', n;
  end if;
  return new;
end $$;
drop trigger if exists pp_rounding_lock on public.school_settings;
create trigger pp_rounding_lock before update on public.school_settings
  for each row execute function public.pp_rounding_guard();

-- ผู้ดูแลระบบ: ปลดล็อกฉุกเฉิน → เปิดให้แก้ (ต้องเขียนเหตุผล · บันทึกประวัติ · ผอ. เห็นในหน้า "วันนี้")
-- หลังแก้ ครูส่งผลใหม่ แล้วผ่านวิชาการและ ผอ. ตามปกติ
create or replace function public.pp_admin_unlock(p_course uuid, p_reason text) returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
declare cur public.pp_course_status; old_st text; me uuid := auth.uid();
begin
  if me is null then raise exception 'ต้องเข้าสู่ระบบก่อน'; end if;
  if not public.is_admin() then raise exception 'ปลดล็อกฉุกเฉินได้เฉพาะผู้ดูแลระบบ'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'ต้องเขียนเหตุผลที่ปลดล็อก'; end if;
  select * into cur from public.pp_course_status where course_id = p_course for update;
  if cur.course_id is null or cur.status not in ('submitted', 'checked', 'approved', 'edit_requested') then
    raise exception 'วิชานี้ไม่ได้ล็อกอยู่ (ตอนนี้: %)', public.pp_status_label(coalesce(cur.status, 'draft'));
  end if;
  old_st := cur.status;
  update public.pp_course_status set
    status = 'reopened', reopened = true, last_reason = btrim(p_reason), last_by = me, updated_at = now()
  where course_id = p_course
  returning * into cur;
  insert into public.pp_approval_events (actor, course_id, action, from_status, to_status, reason)
    values (me, p_course, 'admin_unlock', old_st, 'reopened', btrim(p_reason));
  return cur;
end $$;

revoke execute on function public.pp_is_locked(uuid), public.pp_lock_stop(uuid), public.pp_lock_guard(),
  public.pp_rounding_guard(), public.pp_admin_unlock(uuid, text) from public, anon;
revoke execute on function public.pp_lock_stop(uuid), public.pp_lock_guard(), public.pp_rounding_guard() from authenticated;
grant execute on function public.pp_is_locked(uuid), public.pp_admin_unlock(uuid, text) to authenticated;
