-- =====================================================================
-- หน้าที่ วิชาการ และ ผอ. (ขั้นที่ 1 ของการล็อกผลการเรียน)
-- รันไฟล์นี้ใน Supabase SQL Editor ได้เลย (รันซ้ำได้ และไม่แตะตารางอื่น)
-- เก็บแยกจาก profiles.role เพราะฐานข้อมูลนี้ใช้ร่วมกับแอป WL อื่น
-- คนหนึ่งมีได้หลายหน้าที่ · สิทธิ์เดิม (ครู/ผู้ดูแลระบบ) ไม่เปลี่ยน
-- =====================================================================
create table if not exists public.pp_roles (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  role       text not null check (role in ('academic', 'director')),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
comment on table public.pp_roles is
  'หน้าที่ในแอป ปพ.: academic = วิชาการ (ตรวจผลการเรียน) · director = ผอ. (อนุมัติผลการเรียน)';

alter table public.pp_roles enable row level security;
drop policy if exists pp_roles_read on public.pp_roles;
drop policy if exists pp_roles_admin on public.pp_roles;
create policy pp_roles_read  on public.pp_roles for select using (public.is_staff());
create policy pp_roles_admin on public.pp_roles for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.is_academic() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pp_roles r join public.profiles p on p.id = r.user_id
                 where r.user_id = auth.uid() and r.role = 'academic' and p.role in ('teacher', 'admin'))
$$;

create or replace function public.is_director() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pp_roles r join public.profiles p on p.id = r.user_id
                 where r.user_id = auth.uid() and r.role = 'director' and p.role in ('teacher', 'admin'))
$$;

revoke all on function public.is_academic() from public, anon;
revoke all on function public.is_director() from public, anon;
grant execute on function public.is_academic() to authenticated;
grant execute on function public.is_director() to authenticated;
