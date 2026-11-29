// ทดสอบตารางบันทึกน้ำหนัก-ส่วนสูง:  node tests/report-hwform.test.mjs
import assert from 'node:assert/strict';
import { fmt, roundDate, classLabel, hwFormReport } from '../js/views/report-hwform.js';

assert.equal(fmt('45.00'), '45'); assert.equal(fmt(45.5), '45.5'); assert.equal(fmt(null), ''); assert.equal(fmt(''), '');
assert.equal(roundDate([{ measured_on: '2026-05-18' }, { measured_on: '2026-05-19' }, { measured_on: '2026-05-19' }]), '2026-05-19');
assert.equal(roundDate([]), null);
assert.equal(classLabel({ level: 'ม.2', room: 1, academic_year: 2569 }, [{ level: 'ม.2', room: 1, academic_year: 2569 }]), 'มัธยมศึกษาปีที่ 2');
assert.equal(classLabel({ level: 'ป.1', room: 2, academic_year: 2569 }, [{ level: 'ป.1', room: 1, academic_year: 2569 }, { level: 'ป.1', room: 2, academic_year: 2569 }]), 'ประถมศึกษาปีที่ 1/2');

const roster = [
  { id: 'a', number: 1, prefix: 'เด็กชาย', first_name: 'ยวดยิ่ง', last_name: 'เฉพาะตรง', gender: 'ช' },
  { id: 'b', number: 2, prefix: 'เด็กหญิง', first_name: 'กมลวรรณ', last_name: 'พันธุ์ศรี', gender: 'ญ' },
];
const hm = [
  { student_id: 'a', academic_year: 2569, round: 1, measured_on: '2026-05-18', weight_kg: '45.00', height_cm: '153.0' },
  { student_id: 'b', academic_year: 2569, round: 1, measured_on: '2026-05-18', weight_kg: '39.50', height_cm: null },
];
const db = { async select(t) {
  if (t === 'enrollments') return roster.map((s) => ({ id: `e${s.id}`, student_id: s.id, number: s.number, status: 'active' }));
  if (t === 'students') return roster;
  if (t === 'health_measurements') return hm;
  return [];
} };
const room = { id: 'r1', level: 'ม.2', room: 1, academic_year: 2569 };
const ctx = { db, classrooms: [room], term: { term: 1, academic_year: 2569, start_date: '2026-05-15', end_date: '2026-10-10' }, terms: [],
  settings: { director_name: 'นายอัครวีร  กระแสร์' }, homeroomTeachers: () => [{ full_name: 'นายวรากร  ตรงต่อกิจ' }] };

const all = await hwFormReport(ctx, room, 1);
assert.equal(all.split('class="a4 hwform"').length - 1, 4);                 // ทุกครั้ง = 4 หน้า
assert.match(all, /ตารางบันทึกน้ำหนัก-ส่วนสูง ของนักเรียนชั้นมัธยมศึกษาปีที่ 2/);
assert.match(all, /<b>วันที่บันทึก<\/b>......18 พ.ค. 2569/);
assert.match(all, /<td>45<\/td><td>153<\/td>/);
assert.match(all, /<td>39.5<\/td><td><\/td>/);
assert.match(all, /ครูประจำชั้น/); assert.match(all, /นายอัครวีร  กระแสร์/);
const one = await hwFormReport(ctx, room, 1, { round: 1, blank: true });
assert.equal(one.split('class="a4 hwform"').length - 1, 1);
assert.ok(!one.includes('<td>45</td>') && !one.includes('18 พ.ค.'));          // เว้นว่าง
console.log('report-hwform ok');
