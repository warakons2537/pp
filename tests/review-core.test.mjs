// ตรวจ/อนุมัติผลการเรียน: นับผล ปุ่มที่กดได้ และตัวเลขในหน้า "วันนี้"
import assert from 'node:assert/strict';
import { summarize, snapshotOf, isWaiting, ACTIONS, splitByAction, todoCounts } from '../js/review-core.js';
import { allowedMenus, hasNoDuties } from '../js/menus.js';

const g = (grade, incomplete = false, extra = {}) => ({ grade, incomplete, total: typeof grade === 'number' ? 50 : null, missing: incomplete ? 1 : 0, ...extra });
const s = summarize({ a: g(4), b: g(0), c: g('ร'), d: g('มส'), e: g(2, true), f: g(null) });
assert.deepEqual(s, { n: 6, star: 1, zero: 1, r: 1, ms: 1, blank: 1 });
assert.deepEqual(summarize(null), { n: 0, star: 0, zero: 0, r: 0, ms: 0, blank: 0 });
assert.deepEqual(snapshotOf({ x: g(3) }), [{ student_id: 'x', grade: 3, total: 50, missing: 0 }]);

assert.equal(isWaiting('academic', { status: 'submitted' }), true);
assert.equal(isWaiting('academic', undefined), false, 'ไม่มีแถว = กำลังกรอก');
assert.equal(isWaiting('director', { status: 'checked' }), true);
assert.equal(isWaiting('director', { status: 'submitted' }), false);

const st = { k1: { status: 'submitted' }, k2: { status: 'checked' }, k3: { status: 'approved' } };
const acad = { academic: true, director: false, admin: false, teaches: false };
const dir = { academic: false, director: true, admin: false, teaches: false };
const [check, ret, onBehalf] = ACTIONS.academic;
assert.deepEqual(splitByAction(check, ['k1', 'k2', 'k4'], st, acad).ok, ['k1'], 'ผ่านได้เฉพาะที่ส่งแล้ว');
assert.deepEqual(splitByAction(ret, ['k1', 'k2'], st, acad).ok, ['k1'], 'วิชาการส่งกลับวิชาที่ตรวจแล้วไม่ได้');
assert.deepEqual(splitByAction(onBehalf, ['k1', 'k2', 'k3'], st, acad).ok, ['k2'], 'อนุมัติแทนได้เฉพาะที่ตรวจแล้ว');
const [approve, dret] = ACTIONS.director;
assert.deepEqual(splitByAction(approve, ['k1', 'k2', 'k3'], st, dir).ok, ['k2']);
assert.deepEqual(splitByAction(dret, ['k1', 'k2'], st, dir).ok, ['k2'], 'ผอ. ส่งกลับได้เฉพาะที่ตรวจแล้ว');
assert.equal(splitByAction(approve, ['k2'], st, acad).ok.length, 0, 'วิชาการกดอนุมัติแบบ ผอ. ไม่ได้');
assert.equal(splitByAction(check, ['k1'], st, dir).skip[0].why, 'ตรวจผลได้เฉพาะวิชาการ');

const rows = [{ course_id: 'k1', status: 'submitted' }, { course_id: 'k2', status: 'checked' }, { course_id: 'k5', status: 'draft', last_reason: 'แก้คะแนน' },
  { course_id: 'k6', status: 'draft', last_reason: null }, { course_id: 'old', status: 'submitted' }];
const ids = ['k1', 'k2', 'k5', 'k6'];
assert.deepEqual(todoCounts(rows, { courseIds: ids, myCourseIds: ['k5', 'k6'], isAcademic: true, isDirector: false }), { review: 1, approve: 0, returned: 1, editReq: 0, allowed: 0 }, 'ไม่นับวิชาของภาคอื่น');
assert.deepEqual(todoCounts(rows, { courseIds: ids, myCourseIds: [], isAcademic: false, isDirector: true }), { review: 0, approve: 1, returned: 0, editReq: 0, allowed: 0 });

// เมนู: วิชาการ/ผอ. ได้หน้าของตน + คะแนนรายวิชา · ผู้ดูแลระบบไม่ได้สองหน้านี้ถ้าไม่มีบทบาท
const base = { isAdmin: false, me: { menus: null }, myClassrooms: [], myCourses: [] };
assert.deepEqual([...allowedMenus({ ...base, isAcademic: true })].sort(), ['home', 'reports', 'review', 'scores']);
assert.deepEqual([...allowedMenus({ ...base, isDirector: true })].sort(), ['approve', 'home', 'reports', 'scores']);
assert.equal(allowedMenus({ ...base, isAdmin: true }).has('review'), false);
assert.equal(allowedMenus({ ...base, isAdmin: true, isDirector: true }).has('approve'), true);
assert.equal(allowedMenus({ ...base, me: { menus: ['daily'] }, isAcademic: true }).has('review'), true, 'กำหนดเมนูรายคนแล้วก็ยังเห็นหน้าตามบทบาท');
assert.equal(hasNoDuties({ ...base, isDirector: true }), false);
console.log('review-core: ok');
