// =====================================================================
//  แบบบันทึกเวรประจำวัน (รายเดือน) — A4 แนวนอน 1 หน้า ตามแบบของโรงเรียน
//  - หัว: โรงเรียน · บริเวณที่รับผิดชอบ (พิมพ์บนหน้ากระดาษได้ จำไว้ในเครื่องนี้ แยกตามห้อง) · (นักเรียนชั้น…)
//  - ช่องวันที่ 1–31 ดึงจากเช็กชื่อประจำวัน: / = มา · ส = สาย · ป ล ข · วันหยุด/เสาร์-อาทิตย์แรเงา
//  - ป ล ข = จำนวนวันป่วย ลา ขาด ในเดือน · รวม = จำนวนวันที่มา (มา + สาย)
//  - onlyAbsent = เว้นช่องวันที่มาไว้ให้ครูติ๊กเวรเอง (แสดงเฉพาะ ป ล ข)
//  - เติมแถวว่างให้เต็มหน้า (ไว้เขียนชื่อเพิ่ม)
// =====================================================================
import { esc, iso, fromIso, fullName, daysInMonth, THAI_MONTHS, STATUS } from '../util.js?v=2569.11.1-52';
import { getRoster, dropLeft } from '../data.js?v=2569.11.1-52';
import { loadSchoolDays, dayMapOf, isHoliday } from '../holidays.js?v=2569.11.1-52';
import { classLabel } from './report-hwform.js?v=2569.11.1-52';

const KEY = 'wl-duty';
export const MIN_ROWS = 24;   // แถวทั้งหมดอย่างน้อย (รวมแถวว่าง) ให้เต็มหน้า A4 แนวนอน

const loadAreas = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const saveAreas = (a) => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* เครื่องไม่ให้จำค่า */ } };

// สรุปของนักเรียนหนึ่งคนในเดือน: marks[i] = เครื่องหมายวันที่ i+1 · c = จำนวน มา/ป่วย/ลา/ขาด
export function dutyRow(statusOf, days, { onlyAbsent = false } = {}) {
  const c = { came: 0, sick: 0, leave: 0, absent: 0 };
  const marks = days.map((d) => {
    const st = statusOf(d);
    if (!st) return '';
    if (st === 'present' || st === 'late') { c.came++; return onlyAbsent ? '' : STATUS[st].mark; }
    c[st]++; return STATUS[st].mark;
  });
  return { marks, c };
}

export async function dutyReport(ctx, room, ym, { onlyAbsent = false } = {}) {
  const [y, m0] = String(ym).split('-').map(Number);
  const nd = daysInMonth(y, m0);
  const from = iso(new Date(y, m0, 1)); const to = iso(new Date(y, m0, nd));
  const [roster, rows, sd] = await Promise.all([
    getRoster(ctx.db, room.id, { from, to }).then((r) => dropLeft(ctx, r)),
    ctx.db.select('daily_attendance', { eq: { classroom_id: room.id }, gte: { date: from }, lte: { date: to } }),
    loadSchoolDays(ctx.db, from, to),
  ]);
  const hol = dayMapOf(sd.rows);
  const mk = new Map(rows.map((r) => [`${r.student_id}|${r.date}`, r.status]));
  const days = Array.from({ length: nd }, (_, i) => iso(new Date(y, m0, i + 1)));
  const off = (d) => [0, 6].includes(fromIso(d).getDay()) || isHoliday(hol, d);
  const shade = (d) => (off(d) ? ' class="off"' : '');
  const blankDays = days.map((d) => `<td${shade(d)}></td>`).join('');

  const body = roster.map((s, i) => {
    const { marks, c } = dutyRow((d) => mk.get(`${s.id}|${d}`), days, { onlyAbsent });
    return `<tr><td>${s.number ?? i + 1}</td><td class="l">${esc(fullName(s))}</td>${marks.map((x, j) => `<td${shade(days[j])}>${x}</td>`).join('')}
      <td>${c.sick || ''}</td><td>${c.leave || ''}</td><td>${c.absent || ''}</td><td>${c.came || ''}</td><td></td></tr>`;
  }).join('');
  const blanks = Array.from({ length: Math.max(0, MIN_ROWS - roster.length) }, (_, i) =>
    `<tr><td>${roster.length + i + 1}</td><td class="l"></td>${blankDays}<td></td><td></td><td></td><td></td><td></td></tr>`).join('');

  const area = loadAreas()[room.id] || '';
  const teachers = ctx.homeroomTeachers(room.id);
  const sign = (name, role) => `<div>ลงชื่อ.......................................${esc(role)}<br>(${esc(name || '.......................................')})</div>`;
  return `<div class="a4 land duty">
    <h2>โรงเรียน${esc(ctx.settings.school_name || '')}</h2>
    <div class="duty-l2"><span>บริเวณ</span><span class="duty-area" contenteditable="true" spellcheck="false" data-room="${esc(room.id)}"
      title="คลิกเพื่อพิมพ์บริเวณที่รับผิดชอบ (จำไว้ในเครื่องนี้)">${esc(area)}</span>
      <span>(นักเรียนชั้น${esc(classLabel(room, ctx.classrooms || []))})</span></div>
    <div class="duty-l3">เดือน <b>${THAI_MONTHS[m0]}</b> พ.ศ. <b>${y + 543}</b></div>
    <table class="month duty-t"><colgroup><col style="width:7mm"><col style="width:52mm">${days.map(() => '<col>').join('')}<col style="width:6.5mm"><col style="width:6.5mm"><col style="width:6.5mm"><col style="width:8mm"><col style="width:16mm"></colgroup>
      <thead><tr><th>ที่</th><th>ชื่อ-นามสกุล</th>${days.map((d, i) => `<th${shade(d)}>${i + 1}</th>`).join('')}
        <th>ป</th><th>ล</th><th>ข</th><th>รวม</th><th>หมายเหตุ</th></tr></thead>
      <tbody>${body}${blanks}</tbody></table>
    <div class="legend">ช่องวันที่ดึงจากเช็กชื่อประจำวัน: ${onlyAbsent ? '' : '/ = มา · ส = สาย · '}ป = ป่วย · ล = ลา · ข = ขาด · ช่องแรเงา = เสาร์-อาทิตย์/วันหยุด · รวม = จำนวนวันที่มา (มา + สาย)</div>
    <div class="sign duty-sign">${(teachers.length ? teachers : [{ full_name: '' }]).map((t) => sign(t.full_name, 'ครูประจำชั้น')).join('')}</div>
    <div class="no-print muted duty-hint">คลิกหลังคำว่า "บริเวณ" เพื่อพิมพ์บริเวณ/อาคารที่รับผิดชอบ (จำไว้ในเครื่องนี้ แยกตามห้อง)</div>
  </div>`;
}

// บริเวณที่พิมพ์บนหน้ากระดาษ → จำไว้ในเครื่อง
export function wireDuty(paper) {
  paper.querySelectorAll('.duty-area').forEach((e) => e.addEventListener('input', () => {
    const a = loadAreas(); const v = e.innerText.trim();
    if (v) a[e.dataset.room] = v; else delete a[e.dataset.room];
    saveAreas(a);
  }));
}
