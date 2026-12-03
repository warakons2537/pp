-- =====================================================================
-- แบบบันทึกเวรประจำวัน: เก็บวันเวรรายคน และบริเวณที่รับผิดชอบของแต่ละห้อง ลงฐานข้อมูล (ทุกเครื่องเห็นเหมือนกัน)
-- รันไฟล์นี้ใน Supabase SQL Editor ได้เลย (รันซ้ำได้ และไม่แตะข้อมูลเดิม)
--  enrollments.duty_day = วันเวร 1–5 (จันทร์–ศุกร์) · null = ยังไม่กำหนด
--  duty_areas = บริเวณ/อาคารที่รับผิดชอบ รายห้อง
--  ครูทุกคนอ่านได้ · แก้ได้เฉพาะผู้ดูแลระบบและครูประจำชั้นของห้องนั้น
-- =====================================================================
alter table public.enrollments add column if not exists duty_day smallint;
alter table public.enrollments drop constraint if exists enrollments_duty_day_chk;
alter table public.enrollments add constraint enrollments_duty_day_chk check (duty_day between 1 and 5);

create table if not exists public.duty_areas (
  classroom_id  uuid primary key references public.classrooms(id) on delete cascade,
  area          text not null default '',
  updated_at    timestamptz not null default now()
);
alter table public.duty_areas enable row level security;
drop policy if exists duty_areas_read  on public.duty_areas;
drop policy if exists duty_areas_write on public.duty_areas;
create policy duty_areas_read  on public.duty_areas for select using (public.is_staff());
create policy duty_areas_write on public.duty_areas for all
  using (public.is_admin() or public.is_homeroom_of(classroom_id))
  with check (public.is_admin() or public.is_homeroom_of(classroom_id));
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.duty_areas;
    exception when duplicate_object then null; end;
  end if;
end $$;

notify pgrst, 'reload schema';
