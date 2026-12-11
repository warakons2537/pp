-- =====================================================================
-- ขอแก้ผลการเรียนหลังอนุมัติ (ขั้นที่ 6 ของการล็อกผลการเรียน)
-- รันไฟล์นี้ใน Supabase SQL Editor ได้เลย (รันซ้ำได้) ต้องรัน pp_course_status.sql และ pp_lock.sql ก่อน
-- ครูผู้สอน: ขอแก้ไขวิชาที่อนุมัติแล้ว พร้อมเหตุผล (เลือกนักเรียนได้ ไม่เลือก = ทั้งวิชา) → ขอแก้ไข รอพิจารณา (ยังล็อก)
-- ผอ.: อนุญาต → เปิดให้แก้ (ครูแก้แล้วส่งผลใหม่ ผ่านวิชาการและ ผอ. ตามปกติ) หรือไม่อนุญาตพร้อมเหตุผล → กลับเป็นอนุมัติแล้ว
-- วิชาการ: ไม่รับคำขอพร้อมเหตุผลได้ และอนุญาตแทน ผอ. ได้เมื่อ ผอ. ลงนามแล้ว (บันทึกว่าทำแทน)
-- =====================================================================

-- นักเรียนที่ขอแก้ (ว่าง = ทั้งวิชา)
alter table public.pp_approval_events add column if not exists students uuid[];

-- ตัวช่วยภายใน: เปลี่ยนสถานะของคำขอแก้ + บันทึกประวัติ
create or replace function public.pp_edit_move(p_course uuid, p_action text, p_from text, p_to text,
                                               p_reason text default null, p_on_behalf boolean default false,
                                               p_students uuid[] default null)
returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
declare cur public.pp_course_status; me uuid := auth.uid();
begin
  if me is null then raise exception 'ต้องเข้าสู่ระบบก่อน'; end if;
  select * into cur from public.pp_course_status where course_id = p_course for update;
  if cur.course_id is null or cur.status <> p_from then
    raise exception 'ทำขั้นนี้ไม่ได้ เพราะสถานะของวิชาเปลี่ยนไปแล้ว (ตอนนี้: %)', public.pp_status_label(coalesce(cur.status, 'draft'));
  end if;
  update public.pp_course_status set
    status      = p_to,
    reopened    = case when p_action = 'allow_edit' then true else reopened end,
    last_reason = case when p_action = 'allow_edit' then null else p_reason end,
    last_by     = me,
    updated_at  = now()
  where course_id = p_course
  returning * into cur;
  insert into public.pp_approval_events (actor, course_id, action, from_status, to_status, reason, on_behalf, students)
    values (me, p_course, p_action, p_from, p_to, p_reason, p_on_behalf,
            case when cardinality(p_students) > 0 then p_students end);
  return cur;
end $$;
revoke execute on function public.pp_edit_move(uuid, text, text, text, text, boolean, uuid[]) from public, anon, authenticated;

-- ครูผู้สอน (หรือผู้ดูแลระบบ): ขอแก้ไขวิชาที่อนุมัติแล้ว
create or replace function public.pp_request_edit(p_course uuid, p_reason text, p_students uuid[] default null)
returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.teaches(p_course)) then raise exception 'ขอแก้ไขได้เฉพาะครูผู้สอนวิชานี้'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'ต้องเขียนเหตุผลที่ขอแก้ไข'; end if;
  return public.pp_edit_move(p_course, 'request_edit', 'approved', 'edit_requested', btrim(p_reason), false, p_students);
end $$;

-- ผอ.: อนุญาตให้แก้ · วิชาการอนุญาตแทนได้เมื่อ ผอ. ลงนามแล้ว (บันทึกว่าทำแทน)
create or replace function public.pp_allow_edit(p_course uuid, p_on_behalf boolean default false)
returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
begin
  if p_on_behalf then
    if not public.is_academic() then raise exception 'อนุญาตแทน ผอ. ได้เฉพาะวิชาการ'; end if;
  elsif not public.is_director() then raise exception 'อนุญาตให้แก้ได้เฉพาะ ผอ.';
  end if;
  return public.pp_edit_move(p_course, 'allow_edit', 'edit_requested', 'reopened', null, p_on_behalf);
end $$;

-- ผอ. หรือวิชาการ: ไม่อนุญาตพร้อมเหตุผล → กลับเป็นอนุมัติแล้ว (ยังล็อก)
create or replace function public.pp_deny_edit(p_course uuid, p_reason text)
returns public.pp_course_status
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_director() or public.is_academic()) then raise exception 'ไม่อนุญาตคำขอแก้ได้เฉพาะ ผอ. หรือวิชาการ'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'ต้องเขียนเหตุผลที่ไม่อนุญาต'; end if;
  return public.pp_edit_move(p_course, 'deny_edit', 'edit_requested', 'approved', btrim(p_reason));
end $$;

revoke execute on function public.pp_request_edit(uuid, text, uuid[]), public.pp_allow_edit(uuid, boolean),
  public.pp_deny_edit(uuid, text) from public, anon;
grant execute on function public.pp_request_edit(uuid, text, uuid[]), public.pp_allow_edit(uuid, boolean),
  public.pp_deny_edit(uuid, text) to authenticated;
