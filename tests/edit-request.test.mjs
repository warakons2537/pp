// ขอแก้ผลการเรียนหลังอนุมัติ: ใครทำอะไรได้ สถานะเปลี่ยนเป็นอะไร และไฟล์ SQL ตรงกับกติกา
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { denyReason, applyAction, isLocked, ACTION_LABEL } from '../js/course-status.js';
import { ACTIONS, isWaiting, splitByAction, todoCounts } from '../js/review-core.js';

const teacher = { teaches: true, admin: false, academic: false, director: false };
const other = { teaches: false, admin: false, academic: false, director: false };
const acad = { teaches: false, admin: false, academic: true, director: false };
const dir = { teaches: false, admin: false, academic: false, director: true };
const step = (a, row, who, opt = {}) => { const why = denyReason(a, row, who, opt); if (why) throw new Error(why); return applyAction(a, row, 'k1', 'u', opt, 't'); };
const approved = { course_id: 'k1', status: 'approved', reopened: false, approved_by: 'd1' };

// ครูขอแก้: ต้องเป็นครูผู้สอน ต้องมีเหตุผล และขอได้เฉพาะวิชาที่อนุมัติแล้ว
assert.match(denyReason('request_edit', approved, other, { reason: 'x' }), /เฉพาะครูผู้สอน/);
assert.match(denyReason('request_edit', approved, teacher, { reason: '  ' }), /ต้องเขียนเหตุผล/);
assert.match(denyReason('request_edit', { status: 'checked' }, teacher, { reason: 'x' }), /สถานะของวิชาเปลี่ยนไปแล้ว/);
const rq = step('request_edit', approved, teacher, { reason: ' ใส่คะแนนสอบผิด ', students: ['s1', 's2'] });
assert.equal(rq.row.status, 'edit_requested'); assert.equal(rq.row.last_reason, 'ใส่คะแนนสอบผิด');
assert.equal(isLocked(rq.row), true, 'ระหว่างรอพิจารณายังล็อก');
assert.deepEqual([rq.event.action, rq.event.reason, rq.event.students], ['request_edit', 'ใส่คะแนนสอบผิด', ['s1', 's2']]);
assert.equal(step('request_edit', approved, teacher, { reason: 'x', students: [] }).event.students, null, 'ไม่เลือก = ทั้งวิชา');

// ผอ. อนุญาต → เปิดให้แก้ · วิชาการอนุญาตแทนได้ · ครูอนุญาตเองไม่ได้
assert.match(denyReason('allow_edit', rq.row, teacher), /เฉพาะ ผอ\./);
assert.match(denyReason('allow_edit', rq.row, acad), /เฉพาะ ผอ\./);
assert.equal(denyReason('allow_edit', rq.row, acad, { onBehalf: true }), '');
assert.match(denyReason('allow_edit', rq.row, dir, { onBehalf: true }), /เฉพาะวิชาการ/);
assert.match(denyReason('allow_edit', approved, dir), /สถานะของวิชาเปลี่ยนไปแล้ว/, 'ยังไม่มีคำขอ');
const al = step('allow_edit', rq.row, dir);
assert.deepEqual([al.row.status, al.row.reopened, al.row.last_reason], ['reopened', true, null]);
assert.equal(isLocked(al.row), false, 'อนุญาตแล้วครูแก้ได้');
assert.equal(step('allow_edit', rq.row, acad, { onBehalf: true }).event.on_behalf, true);

// แก้แล้วส่งใหม่ → ผ่านวิชาการ → ผอ. อนุมัติ (ส่งกลับระหว่างทางกลับไปที่ "เปิดให้แก้")
const sub = step('submit', al.row, teacher).row;
assert.equal(sub.status, 'submitted');
assert.equal(step('return', sub, acad, { reason: 'ยังไม่ครบ' }).row.status, 'reopened');
const ok = step('approve', step('check', sub, acad).row, dir).row;
assert.deepEqual([ok.status, ok.reopened], ['approved', false]);

// ไม่อนุญาต: ผอ. หรือวิชาการ ต้องมีเหตุผล กลับเป็นอนุมัติแล้ว (ยังล็อก)
assert.match(denyReason('deny_edit', rq.row, teacher, { reason: 'x' }), /เฉพาะ ผอ\. หรือวิชาการ/);
assert.match(denyReason('deny_edit', rq.row, dir, { reason: ' ' }), /ต้องเขียนเหตุผล/);
const dn = step('deny_edit', rq.row, acad, { reason: 'ให้ใช้ซ่อมเสริมแทน' });
assert.deepEqual([dn.row.status, dn.row.last_reason, dn.event.reason], ['approved', 'ให้ใช้ซ่อมเสริมแทน', 'ให้ใช้ซ่อมเสริมแทน']);
assert.equal(isLocked(dn.row), true);
assert.equal(ACTION_LABEL.request_edit, 'ขอแก้ไข');

// หน้าตรวจ/อนุมัติ: คำขอแก้อยู่ในรายการรอ · ปุ่มกดได้เฉพาะวิชาที่ขอแก้
assert.equal(isWaiting('director', { status: 'edit_requested' }), true);
assert.equal(isWaiting('academic', { status: 'edit_requested' }), true);
const st = { k1: { status: 'edit_requested' }, k2: { status: 'checked' } };
const pick = (mode, key, onBehalf = false) => ACTIONS[mode].find((a) => a.key === key && !!a.onBehalf === onBehalf);
assert.deepEqual(splitByAction(pick('director', 'allow_edit'), ['k1', 'k2'], st, dir).ok, ['k1']);
assert.deepEqual(splitByAction(pick('director', 'deny_edit'), ['k1', 'k2'], st, dir).ok, ['k1']);
assert.deepEqual(splitByAction(pick('academic', 'allow_edit', true), ['k1'], st, acad).ok, ['k1']);
assert.deepEqual(splitByAction(pick('academic', 'deny_edit'), ['k1'], st, acad).ok, ['k1']);
assert.equal(ACTIONS.director[0].key, 'approve', 'ปุ่มอนุมัติทั้งห้องใช้ปุ่มแรก');
for (const a of [...ACTIONS.academic, ...ACTIONS.director]) assert.equal(!!a.why, ['return', 'deny_edit'].includes(a.key), a.label);

// หน้า "วันนี้": ผอ. เห็นจำนวนคำขอ · ครูเห็นวิชาที่ได้รับอนุญาต (ไม่ปนกับที่ถูกส่งกลับ)
const rows = [{ course_id: 'k1', status: 'edit_requested' }, { course_id: 'k2', status: 'reopened', last_reason: null },
  { course_id: 'k3', status: 'reopened', last_reason: 'ส่งกลับ' }];
assert.deepEqual(todoCounts(rows, { courseIds: ['k1', 'k2', 'k3'], myCourseIds: ['k2', 'k3'], isAcademic: false, isDirector: true }),
  { review: 0, approve: 0, returned: 1, editReq: 1, allowed: 1 });

// ไฟล์ SQL
const sql = readFileSync(new URL('../supabase/pp_edit_request.sql', import.meta.url), 'utf8');
for (const f of ['pp_request_edit', 'pp_allow_edit', 'pp_deny_edit']) {
  assert.match(sql, new RegExp(`create or replace function public\\.${f}\\(`), f);
  assert.match(sql, new RegExp(`grant execute on function[^;]*${f}`), `${f} ให้ผู้ที่เข้าสู่ระบบเรียกได้`);
}
assert.match(sql, /'request_edit', 'approved', 'edit_requested'/);
assert.match(sql, /'allow_edit', 'edit_requested', 'reopened'/);
assert.match(sql, /'deny_edit', 'edit_requested', 'approved'/);
assert.match(sql, /revoke execute on function public\.pp_edit_move[^;]*authenticated/, 'ตัวช่วยภายในเรียกตรงไม่ได้');
assert.match(sql, /add column if not exists students uuid\[\]/);
console.log('edit-request: ok');
