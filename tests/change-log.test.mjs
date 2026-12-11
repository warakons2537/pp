// ประวัติการแก้คะแนน: ตรรกะเดียวกับ trigger ใน supabase/pp_change_log.sql
import assert from 'node:assert/strict';
import { diffRows, showValue } from '../js/change-log.js';

const items = { i1: { id: 'i1', course_id: 'k1', kind: 'score', title: 'สอบกลางภาค', code: null, max_score: 20 },
  i2: { id: 'i2', course_id: 'k1', kind: 'indicator', title: 'อ่านออกเสียง', code: 'ต 1.1 ม.1/1', max_score: null } };
const byId = (id) => items[id];

// คะแนน: เปลี่ยนจริงเท่านั้นจึงบันทึก (นำเข้าไฟล์ซ้ำค่าเดิม = ไม่มีประวัติ)
assert.deepEqual(diffRows('item_scores', { item_id: 'i1', student_id: 's1', score: 8, passed: null }, { item_id: 'i1', student_id: 's1', score: 8, passed: null }, byId), []);
assert.deepEqual(diffRows('item_scores', null, { item_id: 'i1', student_id: 's1', score: null, passed: null }, byId), [], 'แถวว่าง = ไม่บันทึก');
assert.deepEqual(diffRows('item_scores', { item_id: 'i1', student_id: 's1', score: 8 }, { item_id: 'i1', student_id: 's1', score: 12 }, byId),
  [{ course_id: 'k1', student_id: 's1', item_id: 'i1', item_title: 'สอบกลางภาค', field: 'score', old_value: '8', new_value: '12' }]);
assert.equal(diffRows('item_scores', null, { item_id: 'i2', student_id: 's1', passed: true }, byId)[0].item_title, 'ต 1.1 ม.1/1', 'ตัวชี้วัดใช้รหัส');
assert.deepEqual(diffRows('item_scores', { item_id: 'gone', student_id: 's1', score: 5 }, null, byId), [], 'ช่องถูกลบไปพร้อมกัน = ไม่บันทึกซ้ำ');

// ช่องคะแนน
assert.equal(diffRows('assessment_items', null, items.i1)[0].field, 'item_add');
assert.equal(diffRows('assessment_items', items.i1, null)[0].field, 'item_del');
assert.deepEqual(diffRows('assessment_items', items.i1, { ...items.i1, sort_order: 3 }), [], 'ย้ายลำดับ = ไม่บันทึก');
assert.equal(diffRows('assessment_items', items.i1, { ...items.i1, max_score: 30 })[0].new_value, '30');

// สัดส่วน และ ร/มส (หมายเหตุไม่บันทึก)
assert.deepEqual(diffRows('courses', { id: 'k1', midterm_ratio: 70, final_ratio: 30 }, { id: 'k1', midterm_ratio: 60, final_ratio: 40 }).map((r) => [r.old_value, r.new_value]), [['70:30', '60:40']]);
assert.deepEqual(diffRows('courses', { id: 'k1', midterm_ratio: 70, final_ratio: 30, sort_order: 1 }, { id: 'k1', midterm_ratio: 70, final_ratio: 30, sort_order: 2 }), []);
assert.deepEqual(diffRows('course_results', { course_id: 'k1', student_id: 's1', special: null, remark: 'ก' }, { course_id: 'k1', student_id: 's1', special: null, remark: 'ข' }), []);
assert.deepEqual(diffRows('course_results', null, { course_id: 'k1', student_id: 's1', special: 'มส', ms_waived: true }).map((r) => r.field), ['special', 'ms_waived']);

// แสดงผล
assert.equal(showValue('score', '8.50'), '8.5');
assert.equal(showValue('passed', 'false'), 'มผ');
assert.equal(showValue('special', null), '—');
console.log('change-log ok');
