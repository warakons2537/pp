// ทดสอบแบบบันทึกเวรประจำวัน:  node tests/report-duty.test.mjs
import assert from 'node:assert/strict';
import { dutyRow, dutyReport, MIN_ROWS, nextDutyDay, wireDuty } from '../js/views/report-duty.js';

// แถวของนักเรียน: มา/สาย นับรวม · ป ล ข นับแยก · onlyAbsent เว้นช่องมาไว้
const days = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'];
const st = { '2026-11-02': 'present', '2026-11-03': 'late', '2026-11-04': 'sick', '2026-11-05': 'absent' };
const r = dutyRow((d) => st[d], days);
assert.deepEqual(r.marks, ['/', 'ส', 'ป', 'ข', '']);
assert.deepEqual(r.c, { came: 2, sick: 1, leave: 0, absent: 1, duty: 0 });
// วันเวร: อังคาร (2) → 3 พ.ย. สาย = ทำเวร ✓ · พุธ (3) ป่วย = ไม่นับ · วันหยุดไม่ใช่วันเวร
const tue = dutyRow((d) => st[d], days, { dutyDay: 2 });
assert.deepEqual(tue.marks, ['/', '✓', 'ป', 'ข', '']); assert.equal(tue.c.duty, 1);
assert.deepEqual(tue.isDuty, [false, true, false, false, false]);
assert.equal(dutyRow((d) => st[d], days, { dutyDay: 3 }).c.duty, 0);
assert.equal(dutyRow((d) => st[d], days, { dutyDay: 2, off: (d) => d === '2026-11-03' }).c.duty, 0);
assert.deepEqual([0, 1, 4, 5].map(nextDutyDay), [1, 2, 5, 0]);
assert.deepEqual(dutyRow((d) => st[d], days, { onlyAbsent: true }).marks, ['', '', 'ป', 'ข', '']);

// หน้ากระดาษทั้งหน้า (ฐานข้อมูลจำลอง)
const store = { 'wl-duty': JSON.stringify({ r1: 'ห้องประชุม อาคารฟ้า' }), 'wl-duty-days': JSON.stringify({ a: 1 }) };   // a ทำเวรวันจันทร์
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem() {} };
const roster = [
  { id: 'a', number: 1, prefix: 'เด็กชาย', first_name: 'ยวดยิ่ง', last_name: 'เฉพาะตรง', gender: 'ช' },
  { id: 'b', number: 2, prefix: 'เด็กหญิง', first_name: 'กมลวรรณ', last_name: 'พันธุ์ศรี', gender: 'ญ' },
];
const rows = [
  { student_id: 'a', date: '2026-11-02', status: 'present' }, { student_id: 'b', date: '2026-11-02', status: 'leave' },
  { student_id: 'a', date: '2026-11-03', status: 'absent' }, { student_id: 'b', date: '2026-11-03', status: 'present' },
];
const db = { async select(t, q) {
  if (t === 'enrollments') return roster.map((s) => ({ id: `e${s.id}`, student_id: s.id, number: s.number, status: 'active' }));
  if (t === 'students') return roster;
  if (t === 'daily_attendance') return rows.filter((x) => x.date >= q.gte.date && x.date <= q.lte.date);
  if (t === 'school_days') return [{ day: '2026-11-27', name: 'วันกีฬาสี', kind: 'holiday' }];
  return [];
} };
const room = { id: 'r1', level: 'ม.2', room: 1, academic_year: 2569 };
const ctx = { db, classrooms: [room], settings: { school_name: 'บ้านวังลึก(ยุวนาฏชนูทิศ)' }, homeroomTeachers: () => [{ full_name: 'นายครู ประจำชั้น' }] };
const html = await dutyReport(ctx, room, '2026-10');   // พฤศจิกายน 2569 (m0 = 10)
assert.match(html, /โรงเรียนบ้านวังลึก\(ยุวนาฏชนูทิศ\)/);
assert.match(html, /ห้องประชุม อาคารฟ้า/);
assert.match(html, /\(นักเรียนชั้นมัธยมศึกษาปีที่ 2\)/);
assert.match(html, /เดือน <b>พฤศจิกายน<\/b> พ\.ศ\. <b>2569<\/b>/);
assert.match(html, /เด็กชายยวดยิ่ง เฉพาะตรง/);
assert.equal((html.match(/<th(?: class="off")?>\d+<\/th>/g) || []).length, 30);   // 30 วัน
assert.equal((html.match(/<tbody>[\s\S]*<\/tbody>/)[0].match(/<tr>/g) || []).length, MIN_ROWS);   // เติมแถวว่างเต็มหน้า
// a: เวรวันจันทร์ 2 พ.ย. มา = ✓ · 3 พ.ย. ขาด → ป ล ข = '', '', 1 · รวม (วันที่ทำเวร) 1
assert.match(html, /data-sid="a" data-eid="ea" data-v="1"[^>]*>จ<\/td>/);
assert.match(html, /<td class="dd">✓<\/td>\s*<td>ข<\/td>|<td class="dd">✓<\/td><td>ข<\/td>/);
assert.match(html, /<td><\/td><td><\/td><td>1<\/td><td>1<\/td><td><\/td><\/tr>/);
// b ยังไม่กำหนดวันเวร: รวมว่าง
assert.match(html, /data-sid="b" data-eid="eb" data-v="0"[^>]*><\/td>/);
assert.match(html, /<td>1<\/td><td><\/td><td><\/td><td><\/td><\/tr>/);
assert.equal((html.match(/class="dd"/g) || []).length, 5);   // จันทร์ พ.ย. 2569: 2 9 16 23 30
// วันหยุด 27 พ.ย. และเสาร์ 7 พ.ย. แรเงา
assert.match(html, /<th class="off">27<\/th>/);
assert.match(html, /<th class="off">7<\/th>/);
assert.match(html, /นายครู ประจำชั้น/);
// แถวสรุป: มีเวร = a (จันทร์) 5 วัน · ทำเวร = 2 พ.ย. 1 คน · 9 พ.ย. ยังไม่เช็กชื่อ = 0 · รวมทั้งเดือน 1 ครั้ง
const foot = html.match(/<tfoot>[\s\S]*<\/tfoot>/)[0];
const [due, done] = foot.split('</tr>');
assert.equal((due.match(/<td>1<\/td>/g) || []).length, 5);
assert.match(done, /ทำเวร \(คน\)<\/td><td class="off"><\/td><td>1<\/td>/);
assert.match(done, /<td><\/td><td>1<\/td><td>1<\/td><td>1<\/td><td><\/td>$/);
assert.match(html, /รวมทั้งเดือนทำเวร 1 ครั้ง/);
// แสดงเฉพาะ ป ล ข
const abs = await dutyReport(ctx, room, '2026-10', { onlyAbsent: true });
assert.ok(!/<td>\/<\/td>/.test(abs) && /<td>ล<\/td>/.test(abs));
assert.match(html, /data-store="local"/);   // ยังไม่ได้รัน duty.sql = จำไว้ในเครื่อง
assert.match(html, /supabase\/duty\.sql/);

// ---------- ฐานข้อมูล (รัน duty.sql แล้ว): enrollments.duty_day + duty_areas ----------
{
  const enr = roster.map((x) => ({ id: `e${x.id}`, student_id: x.id, number: x.number, status: 'active', duty_day: x.id === 'b' ? 2 : null }));
  const areas = [];
  const calls = [];
  const saved = { 'wl-duty': JSON.stringify({ r1: 'ลานหน้าเสาธง' }), 'wl-duty-days': JSON.stringify({ a: 1 }) };
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; } };
  const db3 = { ...db,
    async select(t, q) { if (t === 'enrollments') return enr.map((e) => ({ ...e })); if (t === 'duty_areas') return areas.filter((r) => r.classroom_id === q.eq.classroom_id); return db.select(t, q); },
    async update(t, m, patch) { calls.push([t, m, patch]); const r = enr.find((e) => e.id === m.id); Object.assign(r, patch); return [r]; },
    async upsert(t, rows) { calls.push([t, rows]); areas.push(...rows); return rows; } };
  const h = await dutyReport({ ...ctx, db: db3 }, room, '2026-10');
  assert.match(h, /data-store="db"/);
  // ค่าที่เคยจำไว้ในเครื่องย้ายขึ้นฐานข้อมูล แล้วลบออกจากเครื่อง
  assert.deepEqual(calls[0], ['enrollments', { id: 'ea' }, { duty_day: 1 }]);
  assert.deepEqual(calls[1], ['duty_areas', [{ classroom_id: 'r1', area: 'ลานหน้าเสาธง' }]]);
  assert.deepEqual(JSON.parse(saved['wl-duty-days']), {}); assert.deepEqual(JSON.parse(saved['wl-duty']), {});
  assert.match(h, /ลานหน้าเสาธง/);
  assert.match(h, /data-sid="a" data-eid="ea" data-v="1"[^>]*>จ</);
  assert.match(h, /data-sid="b" data-eid="eb" data-v="2"[^>]*>อ</);   // b เวรวันอังคาร จากฐานข้อมูล
  // คลิกช่องวันเวร → บันทึกลงฐานข้อมูล (จ → อ)
  let clicked = null; let redrawn = 0;
  const td = { dataset: { sid: 'a', eid: 'ea', v: '1' }, addEventListener: (ev, fn) => { clicked = fn; } };
  const paper = { querySelector: () => ({ dataset: { store: 'db' } }), querySelectorAll: (sel) => (sel === '.dd-pick' ? [td] : []) };
  wireDuty(paper, { db: db3 }, () => { redrawn++; });
  await clicked();
  assert.deepEqual(calls.at(-1), ['enrollments', { id: 'ea' }, { duty_day: 2 }]);
  assert.equal(redrawn, 1);
}
console.log('report-duty ok');
