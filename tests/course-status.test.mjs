// สถานะผลการเรียนรายวิชา: กติกาเดียวกับฟังก์ชัน pp_* ใน supabase/pp_course_status.sql
import assert from 'node:assert/strict';
import { denyReason, applyAction, statusOf, STATUS_LABEL } from '../js/course-status.js';

const teacher = { teaches: true }; const other = {}; const acad = { academic: true }; const dir = { director: true }; const admin = { admin: true };
const step = (action, row, who, opt) => { const why = denyReason(action, row, who, opt); if (why) throw new Error(why); return applyAction(action, row, 'k1', 'u1', opt, 't').row; };

assert.equal(statusOf(null), 'draft', 'ไม่มีแถว = กำลังกรอก');
// ส่งผล: เฉพาะครูผู้สอนหรือผู้ดูแลระบบ
assert.match(denyReason('submit', null, other), /เฉพาะครูผู้สอน/);
assert.equal(denyReason('submit', null, admin), '');
let r = step('submit', null, teacher);
assert.equal(r.status, 'submitted'); assert.equal(r.submitted_by, 'u1');
assert.match(denyReason('submit', r, teacher), /สถานะของวิชาเปลี่ยนไปแล้ว/, 'ส่งซ้ำไม่ได้');
// ถอนการส่ง: กลับไปกำลังกรอก
assert.equal(step('withdraw', r, teacher).status, 'draft');
// วิชาการ: ผ่าน / ส่งกลับต้องมีเหตุผล
assert.match(denyReason('check', r, teacher), /เฉพาะวิชาการ/);
assert.match(denyReason('return', r, acad, { reason: '  ' }), /ต้องเขียนเหตุผล/);
const back = applyAction('return', r, 'k1', 'u2', { reason: ' คะแนนกลางภาคไม่ครบ ' }, 't');
assert.equal(back.row.status, 'draft'); assert.equal(back.row.last_reason, 'คะแนนกลางภาคไม่ครบ'); assert.equal(back.event.from_status, 'submitted');
assert.equal(step('submit', back.row, teacher).last_reason, null, 'ส่งใหม่ล้างเหตุผลเดิม');
r = step('check', r, acad);
assert.equal(r.status, 'checked');
assert.match(denyReason('withdraw', r, teacher), /สถานะของวิชาเปลี่ยนไปแล้ว/, 'วิชาการตรวจแล้วถอนไม่ได้');
assert.match(denyReason('return', r, acad, { reason: 'x' }), /เฉพาะ ผอ\./, 'รอ ผอ. ส่งกลับได้เฉพาะ ผอ.');
// อนุมัติ: ผอ. หรือวิชาการทำแทน
assert.match(denyReason('approve', r, acad), /เฉพาะ ผอ\./);
assert.equal(denyReason('approve', r, acad, { onBehalf: true }), '');
assert.match(denyReason('approve', r, dir, { onBehalf: true }), /เฉพาะวิชาการ/);
const ok = applyAction('approve', r, 'k1', 'u3', { onBehalf: true }, 't');
assert.equal(ok.row.status, 'approved'); assert.equal(ok.row.on_behalf, true); assert.equal(ok.event.on_behalf, true);
// เปิดให้แก้: ส่งกลับไปที่เปิดให้แก้ ไม่ใช่กำลังกรอก
const re = step('submit', { course_id: 'k1', status: 'reopened', reopened: true }, teacher);
assert.equal(step('withdraw', re, teacher).status, 'reopened');
assert.ok(Object.values(STATUS_LABEL).includes('อนุมัติแล้ว'));
console.log('course-status ok');
