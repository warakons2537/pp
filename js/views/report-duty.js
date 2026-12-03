// =====================================================================
//  แบบบันทึกเวรประจำวัน (รายเดือน) — A4 แนวนอน 1 หน้า ตามแบบของโรงเรียน
//  - หัว: โรงเรียน · บริเวณที่รับผิดชอบ (พิมพ์บนหน้ากระดาษได้ จำไว้ในเครื่องนี้ แยกตามห้อง) · (นักเรียนชั้น…)
//  - ช่องวันที่ 1–31 ดึงจากเช็กชื่อประจำวัน: / = มา · ส = สาย · ป ล ข · วันหยุด/เสาร์-อาทิตย์แรเงา
//  - วันเวร (จ–ศ) กำหนดรายคน คลิกช่อง "วันเวร" เพื่อเปลี่ยน (จำไว้ในเครื่องนี้) · วันเวรที่มาเรียน = ✓ · ช่องวันเวรมีพื้นสีอ่อน
//  - ป ล ข = จำนวนวันป่วย ลา ขาด ในเดือน · รวม = จำนวนวันที่ทำเวร (วันเวรที่มาเรียน มา/สาย ไม่นับวันหยุด)
//  - onlyAbsent = เว้นช่องวันที่มาไว้ให้ครูติ๊กเวรเอง (แสดงเฉพาะ ป ล ข)
//  - แถวสรุปท้ายตาราง: มีเวร (คน) = จำนวนคนที่กำหนดวันเวรตรงวันนั้น · ทำเวร (คน) = จำนวน ✓ ของวันนั้น
//  - เติมแถวว่างให้เต็มหน้า (ไว้เขียนชื่อเพิ่ม)
// =====================================================================
import { esc, iso, fromIso, fullName, daysInMonth, THAI_MONTHS, STATUS } from '../util.js?v=2569.11.1-54';
import { getRoster, dropLeft } from '../data.js?v=2569.11.1-54';
import { loadSchoolDays, dayMapOf, isHoliday } from '../holidays.js?v=2569.11.1-54';
import { classLabel } from './report-hwform.js?v=2569.11.1-54';

const KEY = 'wl-duty';
const DAYS_KEY = 'wl-duty-days';   // { student_id: 1–5 (จันทร์–ศุกร์) }
export const DUTY_DAYS = ['', 'จ', 'อ', 'พ', 'พฤ', 'ศ'];
export const MIN_ROWS = 22;   // แถวทั้งหมดอย่างน้อย (รวมแถวว่าง) ให้เต็มหน้า A4 แนวนอน

const loadAreas = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const saveAreas = (a) => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* เครื่องไม่ให้จำค่า */ } };
const loadDutyDays = () => { try { return JSON.parse(localStorage.getItem(DAYS_KEY)) || {}; } catch { return {}; } };
const saveDutyDays = (a) => { try { localStorage.setItem(DAYS_KEY, JSON.stringify(a)); } catch { /* */ } };
export const nextDutyDay = (n) => ((Number(n) || 0) + 1) % 6;   // ว่าง → จ → อ → พ → พฤ → ศ → ว่าง

// สรุปของนักเรียนหนึ่งคนในเดือน: marks[i] = เครื่องหมายวันที่ i+1 · isDuty[i] = เป็นวันเวร
//   c = จำนวน มา/ป่วย/ลา/ขาด และ duty = วันที่ทำเวร (วันเวรที่มาเรียน)
export function dutyRow(statusOf, days, { onlyAbsent = false, dutyDay = 0, off = () => false } = {}) {
  const c = { came: 0, sick: 0, leave: 0, absent: 0, duty: 0 };
  const isDuty = days.map((d) => !!dutyDay && fromIso(d).getDay() === Number(dutyDay) && !off(d));
  const marks = days.map((d, i) => {
    const st = statusOf(d);
    if (!st) return '';
    if (st === 'present' || st === 'late') {
      c.came++;
      if (isDuty[i]) { c.duty++; return '✓'; }
      return onlyAbsent ? '' : STATUS[st].mark;
    }
    c[st]++; return STATUS[st].mark;
  });
  return { marks, isDuty, c };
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

  const dutyDays = loadDutyDays();
  const sum = { due: days.map(() => 0), done: days.map(() => 0), sick: 0, leave: 0, absent: 0, duty: 0 };
  const body = roster.map((s, i) => {
    const dd = Number(dutyDays[s.id]) || 0;
    const { marks, isDuty, c } = dutyRow((d) => mk.get(`${s.id}|${d}`), days, { onlyAbsent, dutyDay: dd, off });
    isDuty.forEach((on, j) => { if (on) { sum.due[j]++; if (marks[j] === '✓') sum.done[j]++; } });
    ['sick', 'leave', 'absent', 'duty'].forEach((k) => { sum[k] += c[k]; });
    return `<tr><td>${s.number ?? i + 1}</td><td class="l">${esc(fullName(s))}</td>
      <td class="dd-pick" data-sid="${esc(s.id)}" data-v="${dd}" title="คลิกเพื่อเลือกวันเวร (จ อ พ พฤ ศ)">${DUTY_DAYS[dd]}</td>
      ${marks.map((x, j) => `<td${off(days[j]) ? ' class="off"' : isDuty[j] ? ' class="dd"' : ''}>${x}</td>`).join('')}
      <td>${c.sick || ''}</td><td>${c.leave || ''}</td><td>${c.absent || ''}</td><td>${dd ? c.duty : ''}</td><td></td></tr>`;
  }).join('');
  const blanks = Array.from({ length: Math.max(0, MIN_ROWS - roster.length) }, (_, i) =>
    `<tr><td>${roster.length + i + 1}</td><td class="l"></td><td></td>${blankDays}<td></td><td></td><td></td><td></td><td></td></tr>`).join('');

  const n = (x) => x || '';
  const totals = `<tfoot>
      <tr class="duty-sum"><td colspan="3" class="l">มีเวร (คน)</td>${sum.due.map((x, j) => `<td${shade(days[j])}>${n(x)}</td>`).join('')}<td colspan="5"></td></tr>
      <tr class="duty-sum"><td colspan="3" class="l">ทำเวร (คน)</td>${sum.done.map((x, j) => `<td${shade(days[j])}>${sum.due[j] ? x : ''}</td>`).join('')}
        <td>${n(sum.sick)}</td><td>${n(sum.leave)}</td><td>${n(sum.absent)}</td><td>${n(sum.duty)}</td><td></td></tr></tfoot>`;
  const area = loadAreas()[room.id] || '';
  const teachers = ctx.homeroomTeachers(room.id);
  const sign = (name, role) => `<div>ลงชื่อ.......................................${esc(role)}<br>(${esc(name || '.......................................')})</div>`;
  return `<div class="a4 land duty">
    <h2>โรงเรียน${esc(ctx.settings.school_name || '')}</h2>
    <div class="duty-l2"><span>บริเวณ</span><span class="duty-area" contenteditable="true" spellcheck="false" data-room="${esc(room.id)}"
      title="คลิกเพื่อพิมพ์บริเวณที่รับผิดชอบ (จำไว้ในเครื่องนี้)">${esc(area)}</span>
      <span>(นักเรียนชั้น${esc(classLabel(room, ctx.classrooms || []))})</span></div>
    <div class="duty-l3">เดือน <b>${THAI_MONTHS[m0]}</b> พ.ศ. <b>${y + 543}</b></div>
    <table class="month duty-t"><colgroup><col style="width:7mm"><col style="width:47mm"><col style="width:7mm">${days.map(() => '<col>').join('')}<col style="width:6.5mm"><col style="width:6.5mm"><col style="width:6.5mm"><col style="width:8mm"><col style="width:16mm"></colgroup>
      <thead><tr><th>ที่</th><th>ชื่อ-นามสกุล</th><th class="sm">วัน<br>เวร</th>${days.map((d, i) => `<th${shade(d)}>${i + 1}</th>`).join('')}
        <th>ป</th><th>ล</th><th>ข</th><th>รวม</th><th>หมายเหตุ</th></tr></thead>
      <tbody>${body}${blanks}</tbody>${totals}</table>
    <div class="legend">ช่องวันที่ดึงจากเช็กชื่อประจำวัน: ${onlyAbsent ? '' : '/ = มา · ส = สาย · '}ป = ป่วย · ล = ลา · ข = ขาด · ✓ = มาทำเวร (วันเวรที่มาเรียน) · ช่องแรเงา = เสาร์-อาทิตย์/วันหยุด · รวม = จำนวนวันที่ทำเวร · แถวล่าง: มีเวร = คนที่มีเวรวันนั้น · ทำเวร = คนที่มาทำเวร (✓) · รวมทั้งเดือนทำเวร ${sum.duty} ครั้ง</div>
    <div class="sign duty-sign">${(teachers.length ? teachers : [{ full_name: '' }]).map((t) => sign(t.full_name, 'ครูประจำชั้น')).join('')}</div>
    <div class="no-print muted duty-hint">คลิกหลังคำว่า "บริเวณ" เพื่อพิมพ์บริเวณ/อาคารที่รับผิดชอบ (จำไว้ในเครื่องนี้ แยกตามห้อง) · คลิกช่อง "วันเวร" ของแต่ละคนเพื่อเลือกวัน จ อ พ พฤ ศ (คลิกซ้ำเพื่อเปลี่ยน จำไว้ในเครื่องนี้)</div>
  </div>`;
}

// บริเวณที่พิมพ์บนหน้ากระดาษ / วันเวรรายคน → จำไว้ในเครื่อง · onChange = วาดหน้าใหม่ (นับรวมใหม่)
export function wireDuty(paper, onChange = () => {}) {
  paper.querySelectorAll('.dd-pick').forEach((td) => td.addEventListener('click', () => {
    const a = loadDutyDays(); const v = nextDutyDay(td.dataset.v);
    if (v) a[td.dataset.sid] = v; else delete a[td.dataset.sid];
    saveDutyDays(a); onChange();
  }));
  paper.querySelectorAll('.duty-area').forEach((e) => e.addEventListener('input', () => {
    const a = loadAreas(); const v = e.innerText.trim();
    if (v) a[e.dataset.room] = v; else delete a[e.dataset.room];
    saveAreas(a);
  }));
}
