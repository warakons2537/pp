// ขั้นที่ 7: คำเตือนในหน้าพิมพ์ ปพ. · รายงานแก้ผลหลังอนุมัติ · หน้านักเรียนแสดงเฉพาะวิชาที่อนุมัติ
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { approvalSummary, editRounds, isApproved } from '../js/approval-print.js';

// ---- สรุปการอนุมัติ ----
const courses = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
let s = approvalSummary(courses, [{ course_id: 'a', status: 'approved' }, { course_id: 'b', status: 'checked' }]);
assert.equal(s.total, 3);
assert.deepEqual(s.pending.map((k) => k.id), ['b', 'c'], 'ยังไม่อนุมัติ = ไม่มีสถานะ หรือยังไม่ถึงขั้นอนุมัติ');
assert.equal(s.lastApproveDate, null, 'ยังไม่ครบ ไม่เสนอวันที่');
assert.ok(isApproved({ status: 'edit_requested' }), 'กำลังขอแก้ = ยังนับว่าอนุมัติ (เกรดเดิมยังล็อก)');
assert.ok(!isApproved({ status: 'reopened' }) && !isApproved(undefined));

const all = [{ course_id: 'a', status: 'approved' }, { course_id: 'b', status: 'edit_requested' }, { course_id: 'c', status: 'approved' }];
const ev = (course_id, at, action = 'approve') => ({ course_id, at, action });
s = approvalSummary(courses, all, [ev('a', '2026-10-20T03:00:00Z'), ev('b', '2026-10-28T03:00:00Z'), ev('c', '2026-10-25T03:00:00Z'), ev('x', '2026-12-01T03:00:00Z')]);
assert.equal(s.pending.length, 0);
assert.equal(s.lastApproveDate, '2026-10-28', 'เสนอวันที่ ผอ. อนุมัติวิชาสุดท้าย (ไม่นับวิชาห้องอื่น)');
s = approvalSummary(courses, all, [ev('a', '2026-10-20T03:00:00Z'), ev('a', '2026-11-05T03:00:00Z'), ev('b', '2026-10-28T03:00:00Z'), ev('c', '2026-10-25T03:00:00Z')]);
assert.equal(s.lastApproveDate, '2026-11-05', 'อนุมัติใหม่หลังแก้ = ใช้วันที่ล่าสุด');
assert.equal(approvalSummary(courses, all, [ev('a', '2026-10-20T03:00:00Z')]).lastApproveDate, null, 'ไม่มีประวัติอนุมัติครบทุกวิชา = ไม่เสนอ');
assert.equal(approvalSummary([], []).lastApproveDate, null);

// ---- รอบการแก้หลังอนุมัติ ----
const E = (id, at, action, extra = {}) => ({ id, at: `2026-11-${at}`, action, ...extra });
const C = (id, at, extra = {}) => ({ id, at: `2026-11-${at}`, field: 'score', ...extra });
assert.equal(editRounds([E(1, '01T01', 'submit')], [C(1, '01T00')]), null, 'ยังไม่เคยอนุมัติ = null');

const events = [
  E(1, '01T01', 'submit'), E(2, '02T01', 'check'), E(3, '03T01', 'approve'),
  E(4, '04T01', 'request_edit', { reason: 'พิมพ์ผิด', students: ['s1'] }), E(5, '04T02', 'deny_edit', { reason: 'ไม่จำเป็น' }),
  E(6, '05T01', 'request_edit', { reason: 'ลืมคะแนนเก็บ' }), E(7, '05T02', 'allow_edit', { on_behalf: true }),
  E(8, '05T05', 'submit'), E(9, '05T06', 'check'), E(10, '06T01', 'approve'),
  E(11, '07T01', 'admin_unlock', { reason: 'ฉุกเฉิน' }),
];
const changes = [C(1, '01T00'), C(2, '02T05'), C(3, '05T03', { student_id: 's1' }), C(4, '05T04', { student_id: 's2' }), C(5, '07T02')];
const r = editRounds(events, changes);
assert.equal(r.length, 2, 'คำขอที่ไม่อนุญาตและไม่มีการแก้ ไม่ขึ้นในรายงาน');
assert.equal(r[0].request.reason, 'ลืมคะแนนเก็บ');
assert.equal(r[0].allow.id, 7);
assert.equal(r[0].reapprove.id, 10);
assert.deepEqual(r[0].rows.map((c) => c.id), [3, 4], 'เฉพาะการแก้หลังอนุมัติ ในรอบของคำขอนั้น');
assert.equal(r[1].request.action, 'admin_unlock');
assert.equal(r[1].reapprove, null, 'ยังไม่อนุมัติใหม่');
assert.deepEqual(r[1].rows.map((c) => c.id), [5]);
assert.deepEqual(editRounds(events.slice(0, 3), changes.slice(0, 2)), [], 'อนุมัติแล้วแต่ไม่มีการแก้ = รายการว่าง');
// อนุญาตแล้วแต่ยังไม่ได้แก้ ยังแสดงรอบนั้น
assert.equal(editRounds([...events.slice(0, 3), E(4, '04T01', 'request_edit'), E(5, '04T02', 'allow_edit')], []).length, 1);

// ---- หน้านักเรียน: เฉพาะวิชาที่อนุมัติ (SQL และโหมดทดลอง) ----
const sql = readFileSync(new URL('../supabase/student_grades.sql', import.meta.url), 'utf8');
assert.match(sql, /join public\.pp_course_status cs on cs\.course_id = k\.id and cs\.status in \('approved', 'edit_requested'\)/);
const dbjs = readFileSync(new URL('../js/db.js', import.meta.url), 'utf8');
assert.match(dbjs, /student_grades\([^]*?\['approved', 'edit_requested'\]\.includes/, 'โหมดทดลองกรองแบบเดียวกัน');
console.log('approval-print ok');
