-- =====================================================================
-- ตัวกันกฎสิทธิ์ (policy) หาย · ใช้ร่วมทุกแอป WL ในฐานข้อมูลเดียวกัน
-- ถ้าชุดคำสั่งใดลบ policy ใน schema public แล้วไม่สร้างชื่อเดิมคืนก่อนจบชุด จะยกเลิกทั้งชุด ข้อมูลและสิทธิ์อยู่ครบเหมือนเดิม
-- ลบแล้วสร้างคืนในชุดเดียวกัน หรือลบทั้งตาราง = ทำได้ตามปกติ
-- ถ้าตั้งใจลบหรือเปลี่ยนชื่อ policy จริง ให้ใส่บรรทัดนี้ไว้บนสุดของชุดคำสั่งนั้น:
--   select set_config('wl.allow_policy_drop', 'on', true);
-- รันซ้ำได้
-- =====================================================================
create schema if not exists wl_guard;
revoke all on schema wl_guard from public;

create table if not exists wl_guard.policy_events (
  txid bigint not null default txid_current(),
  tbl  text   not null,
  pol  text   not null,
  kind text   not null check (kind in ('created','dropped')),
  primary key (txid, tbl, pol)          -- เก็บเฉพาะเหตุการณ์แรกของ policy นั้นในชุดคำสั่ง
);
alter table wl_guard.policy_events enable row level security;

create or replace function wl_guard.on_policy_create() returns event_trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  insert into wl_guard.policy_events (tbl, pol, kind)
  select format('%I.%I', n.nspname, c.relname), p.polname, 'created'
    from pg_event_trigger_ddl_commands() d
    join pg_policy p on p.oid = d.objid and d.classid = 'pg_policy'::regclass
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
  on conflict do nothing;
end $$;

create or replace function wl_guard.on_policy_drop() returns event_trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  insert into wl_guard.policy_events (tbl, pol, kind)
  select format('%I.%I', d.address_names[1], d.address_names[2]), d.address_names[3], 'dropped'
    from pg_event_trigger_dropped_objects() d
   where d.object_type = 'policy' and d.address_names[1] = 'public'
  on conflict do nothing;
end $$;

-- ตรวจตอนจบชุดคำสั่ง (ก่อน commit)
create or replace function wl_guard.check_policy() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.kind = 'dropped'
     and coalesce(current_setting('wl.allow_policy_drop', true), '') <> 'on'
     and to_regclass(new.tbl) is not null
     and not exists (select 1 from pg_policy where polrelid = to_regclass(new.tbl) and polname = new.pol) then
    raise exception 'ยกเลิกทั้งชุดคำสั่ง: กฎสิทธิ์ "%" ของตาราง % จะหายไป แอปที่ใช้ตารางนี้จะอ่านข้อมูลไม่ได้', new.pol, new.tbl
      using hint = 'ไม่มีอะไรเปลี่ยนแปลง ถ้าตั้งใจลบจริง ดูวิธีใน pp/supabase/policy_guard.sql';
  end if;
  delete from wl_guard.policy_events where txid = new.txid and tbl = new.tbl and pol = new.pol;
  return null;
end $$;

drop trigger if exists check_policy on wl_guard.policy_events;
create constraint trigger check_policy after insert on wl_guard.policy_events
  deferrable initially deferred for each row execute function wl_guard.check_policy();

drop event trigger if exists wl_guard_policy_create;
create event trigger wl_guard_policy_create on ddl_command_end when tag in ('CREATE POLICY')
  execute function wl_guard.on_policy_create();
drop event trigger if exists wl_guard_policy_drop;
create event trigger wl_guard_policy_drop on sql_drop execute function wl_guard.on_policy_drop();
