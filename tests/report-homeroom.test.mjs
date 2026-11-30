// ทดสอบแบบบันทึกกิจกรรมโฮมรูม:  node tests/report-homeroom.test.mjs
import assert from 'node:assert/strict';
import { mondayOf, weekDays, termWeeks, genderCounts, dayStats, sessionNo, absenteeText, homeroomReport, homeroomPages, weeksBetween } from '../js/views/report-homeroom.js';

// สัปดาห์: เสาร์-อาทิตย์ = สัปดาห์ถัดไป
assert.equal(mondayOf('2026-11-25'), '2026-11-23');   // พุธ
assert.equal(mondayOf('2026-11-23'), '2026-11-23');   // จันทร์
assert.equal(mondayOf('2026-11-28'), '2026-11-30');   // เสาร์
assert.equal(mondayOf('2026-11-29'), '2026-11-30');   // อาทิตย์
assert.deepEqual(weekDays('2026-11-30'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
const wk = termWeeks({ from: '2026-11-02', to: '2027-03-31' }, '2026-11-18');
assert.deepEqual(wk, ['2026-11-02', '2026-11-09', '2026-11-16']);
assert.deepEqual(termWeeks({ from: '2026-11-02', to: '2027-03-31' }, '2026-10-01'), ['2026-11-02']);   // ยังไม่เปิดภาค

const st = (id, n, g, extra = {}) => ({ id, number: n, gender: g, prefix: g === 'ช' ? 'ด.ช.' : 'ด.ญ.', first_name: `ก${n}`, last_name: 'ใจดี', ...extra });
const roster = [st('a', 1, 'ช'), st('b', 2, 'ญ'), st('c', 3, 'ญ'), st('d', 4, 'ช', { entered_on: '2026-11-25' })];
assert.deepEqual(genderCounts(roster), { total: 4, m: 2, f: 2 });

const rows = [
  { student_id: 'a', date: '2026-11-23', status: 'present' }, { student_id: 'b', date: '2026-11-23', status: 'late' },
  { student_id: 'c', date: '2026-11-23', status: 'sick' },
  { student_id: 'a', date: '2026-11-25', status: 'absent' }, { student_id: 'b', date: '2026-11-25', status: 'present' },
  { student_id: 'c', date: '2026-11-25', status: 'leave' }, { student_id: 'd', date: '2026-11-25', status: 'present' },
];
// มา+สาย = เข้าร่วม · ป่วย = ไม่เข้าร่วม · d ยังไม่ย้ายเข้า ไม่นับ
const mon = dayStats(roster, rows, '2026-11-23');
assert.equal(mon.checked, true); assert.equal(mon.join, 2); assert.equal(mon.notJoin, 1);
assert.equal(absenteeText(mon.absentees), 'ไม่เข้าร่วม: 3 ด.ญ.ก3 ใจดี (ป่วย)');
const wed = dayStats(roster, rows, '2026-11-25');
assert.equal(wed.join, 2); assert.equal(wed.notJoin, 2);
// ยังไม่เช็กชื่อ = เว้นว่าง
assert.deepEqual(dayStats(roster, rows, '2026-11-24'), { checked: false, join: null, notJoin: null, absentees: [] });
assert.equal(absenteeText([]), '');

assert.equal(sessionNo(['2026-11-25', '2026-11-23', '2026-11-23', '2026-11-02'], '2026-11-25'), 3);
assert.equal(sessionNo(['2026-11-23'], '2026-11-24'), null);

// หน้ากระดาษทั้งหน้า (ฐานข้อมูลจำลอง)
globalThis.localStorage = { getItem: () => JSON.stringify({ 'r1|2026-11-23': { topic: 'ปลอดภัยทางถนน', ok: 'good' } }), setItem() {} };
const db = {
  async select(t, q) {
    if (t === 'enrollments') return roster.map((s) => ({ id: `e${s.id}`, student_id: s.id, classroom_id: 'r1', number: s.number, status: 'active', entered_on: s.entered_on }));
    if (t === 'students') return roster;
    if (t === 'daily_attendance') return rows.filter((r) => r.date >= q.gte.date && r.date <= q.lte.date);
    if (t === 'school_days') return [{ day: '2026-11-27', name: 'วันกีฬาสี', kind: 'holiday' }];
    return [];
  },
};
const ctx = { db, term: { term: 2, academic_year: 2569, start_date: '2026-11-02', end_date: '2027-03-31' },
  settings: { school_name: 'บ้านวังลึก(ยุวนาฏชนูทิศ)', director_name: 'นายผู้อำนวยการ' },
  homeroomTeachers: () => [{ full_name: 'นายครู ประจำชั้น' }] };
const html = await homeroomReport(ctx, { id: 'r1', level: 'ม.2', room: 1 }, '2026-11-23');
assert.match(html, /แบบบันทึกการจัดกิจกรรมโฮมรูม/);
assert.match(html, /จำนวนนักเรียนทั้งหมด <b>4<\/b> คน/);
assert.match(html, /ชาย <b>2<\/b>/);
assert.match(html, /ปลอดภัยทางถนน/);
assert.match(html, /วันหยุด: วันกีฬาสี/);
assert.match(html, /ไม่เข้าร่วม: 1 ด\.ช\.ก1 ใจดี \(ขาด\), 3 ด\.ญ\.ก3 ใจดี \(ลา\)/);
assert.equal((html.match(/class="hr-main"/g) || []).length, 5);
assert.match(html, /นายครู ประจำชั้น/);
assert.match(html, /<td>1<\/td><td class="hr-date">/);   // ครั้งที่ 1 = วันแรกที่เช็กชื่อในภาค
// หลายสัปดาห์: ลงชื่อเฉพาะหน้าสุดท้าย
assert.deepEqual(weeksBetween(wk, '2026-11-16', '2026-11-02'), wk);
const many = await homeroomPages(ctx, { id: 'r1', level: 'ม.2', room: 1 }, ['2026-11-16', '2026-11-23']);
const pages = many.split('<div class="a4 homeroom">').slice(1);
assert.equal(pages.length, 2);
assert.ok(!pages[0].includes('hr-sign') && pages[1].includes('hr-sign'));
console.log('report-homeroom ok');

// ซ่อนนักเรียนที่ย้ายออกแล้ว (ctx.hideLeft) — ตัดออกจากรายชื่อและจำนวนนักเรียน
{
  const { dropLeft } = await import('../js/data.js');
  const r = [{ id: 'x', enroll_status: 'active' }, { id: 'y', enroll_status: 'left', left_on: '2026-11-25' }];
  assert.equal(dropLeft({}, r).length, 2);
  assert.deepEqual(dropLeft({ hideLeft: true }, r).map((s) => s.id), ['x']);
  const leftRoster = [st('a', 1, 'ช'), st('b', 2, 'ญ', { left_on: '2026-11-25' })];
  const db2 = { ...db, async select(t, q) {
    if (t === 'enrollments') return leftRoster.map((s) => ({ id: `e${s.id}`, student_id: s.id, number: s.number, status: s.left_on ? 'left' : 'active', left_on: s.left_on }));
    if (t === 'students') return leftRoster;
    return db.select(t, q);
  } };
  const show = await homeroomReport({ ...ctx, db: db2 }, { id: 'r1', level: 'ม.2', room: 1 }, '2026-11-23');
  const hide = await homeroomReport({ ...ctx, db: db2, hideLeft: true }, { id: 'r1', level: 'ม.2', room: 1 }, '2026-11-23');
  assert.match(show, /ทั้งหมด <b>2<\/b>/);
  assert.match(hide, /ทั้งหมด <b>1<\/b>/);
  console.log('hide-left ok');
}
