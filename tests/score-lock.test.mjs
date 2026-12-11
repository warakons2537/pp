// ล็อกผลการเรียน + ปลดล็อกฉุกเฉิน: กติกาเดียวกับ supabase/pp_lock.sql
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { denyReason, applyAction, isLocked, LOCKED, ACTION_LABEL } from '../js/course-status.js';

// วิชาที่ล็อก = ส่งแล้วขึ้นไป · กำลังกรอก/เปิดให้แก้ = แก้ได้
assert.equal(isLocked(null), false, 'ไม่มีแถว = กำลังกรอก');
for (const s of ['submitted', 'checked', 'approved', 'edit_requested']) assert.equal(isLocked({ status: s }), true, s);
for (const s of ['draft', 'reopened']) assert.equal(isLocked({ status: s }), false, s);

// ปลดล็อกฉุกเฉิน: เฉพาะผู้ดูแลระบบ ต้องมีเหตุผล และวิชาต้องล็อกอยู่
const admin = { admin: true }; const teacher = { teaches: true }; const dir = { director: true };
const ok = { status: 'approved', approved_by: 'd1', reopened: false };
assert.match(denyReason('admin_unlock', ok, teacher, { reason: 'x' }), /เฉพาะผู้ดูแลระบบ/);
assert.match(denyReason('admin_unlock', ok, dir, { reason: 'x' }), /เฉพาะผู้ดูแลระบบ/);
assert.match(denyReason('admin_unlock', ok, admin, { reason: '  ' }), /ต้องเขียนเหตุผล/);
assert.match(denyReason('admin_unlock', { status: 'draft' }, admin, { reason: 'x' }), /ไม่ได้ล็อก/);
assert.match(denyReason('admin_unlock', null, admin, { reason: 'x' }), /ไม่ได้ล็อก/);
for (const s of LOCKED) assert.equal(denyReason('admin_unlock', { status: s }, admin, { reason: 'x' }), '', s);
const u = applyAction('admin_unlock', ok, 'k1', 'a1', { reason: ' ครูป่วย ' }, 't');
assert.equal(u.row.status, 'reopened'); assert.equal(u.row.reopened, true); assert.equal(u.row.last_reason, 'ครูป่วย');
assert.deepEqual([u.event.action, u.event.from_status, u.event.to_status, u.event.reason], ['admin_unlock', 'approved', 'reopened', 'ครูป่วย']);
assert.equal(ACTION_LABEL.admin_unlock, 'ปลดล็อกฉุกเฉิน');
// หลังปลดล็อก ครูส่งผลใหม่ได้ · ส่งกลับรอบถัดไปกลับไปที่เปิดให้แก้
const again = applyAction('submit', u.row, 'k1', 't1', {}, 't').row;
assert.equal(again.status, 'submitted'); assert.equal(again.last_reason, null);
assert.equal(applyAction('withdraw', again, 'k1', 't1', {}, 't').row.status, 'reopened');

// ไฟล์ SQL: ล็อกครบทุกตาราง สถานะตรงกับฝั่งแอป ไม่ล็อกงานใน SQL Editor และรันซ้ำได้
const sql = readFileSync(new URL('../supabase/pp_lock.sql', import.meta.url), 'utf8');
for (const t of ['item_scores', 'assessment_items', 'course_results', 'period_attendance', 'courses'])
  assert.match(sql, new RegExp(`drop trigger if exists pp_lock on public\\.${t};\\s*create trigger pp_lock before`), t);
assert.match(sql, /drop trigger if exists pp_rounding_lock on public\.school_settings/);
assert.match(sql, new RegExp(`status in \\(${LOCKED.map((s) => `'${s}'`).join(', ')}\\)`), 'สถานะที่ล็อกตรงกับ LOCKED');
assert.match(sql, /if auth\.uid\(\) is null then return coalesce\(new, old\)/);
assert.match(sql, /'admin_unlock'/);
assert.ok(!/create table|drop table|truncate/i.test(sql), 'ไม่สร้าง/ลบตาราง');
console.log('score-lock ok');
