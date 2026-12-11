// =====================================================================
//  แบบบันทึกเวรประจำวัน (รายเดือน) — A4 แนวนอน 1 หน้า ตามแบบของโรงเรียน
//  - หัว: โรงเรียน · บริเวณที่รับผิดชอบ (พิมพ์บนหน้ากระดาษได้ เก็บในตาราง duty_areas รายห้อง) · (นักเรียนชั้น…)
//  - ช่องวันที่ 1–31 ดึงจากเช็กชื่อประจำวัน: / = มา · ส = สาย · ป ล ข · วันหยุด/เสาร์-อาทิตย์แรเงา
//  - วันเวร (จ–ศ) กำหนดรายคน คลิกช่อง "วันเวร" เพื่อเปลี่ยน (เก็บใน enrollments.duty_day) · วันเวรที่มาเรียน = ✓ · ช่องวันเวรมีพื้นสีอ่อน
//  - ป ล ข = จำนวนวันป่วย ลา ขาด ในเดือน · รวม = จำนวนวันที่ทำเวร (วันเวรที่มาเรียน มา/สาย ไม่นับวันหยุด)
//  - onlyAbsent = เว้นช่องวันที่มาไว้ให้ครูติ๊กเวรเอง (แสดงเฉพาะ ป ล ข)
//  - แถวสรุปท้ายตาราง: มีเวร (คน) = จำนวนคนที่กำหนดวันเวรตรงวันนั้น · ทำเวร (คน) = จำนวน ✓ ของวันนั้น
//  - เติมแถวว่างให้เต็มหน้า (ไว้เขียนชื่อเพิ่ม)
//  - ทุกเครื่องเห็นเหมือนกัน: ต้องรัน supabase/duty.sql หนึ่งครั้ง · ยังไม่รัน = จำไว้ในเครื่องนี้แทน (แบบเดิม)
//    ค่าที่เคยจำไว้ในเครื่อง (wl-duty / wl-duty-days) ย้ายขึ้นฐานข้อมูลให้อัตโนมัติเมื่อเปิดหน้านี้ แล้วลบออกจากเครื่อง
// =====================================================================
import { esc, iso, fromIso, fullName, daysInMonth, THAI_MONTHS, STATUS, toast } from '../util.js?v=2569.11.1-58';
import { getRoster, dropLeft } from '../data.js?v=2569.11.1-58';
import { loadSchoolDays, dayMapOf, isHoliday } from '../holidays.js?v=2569.11.1-58';
import { classLabel } from './report-hwform.js?v=2569.11.1-58';

const KEY = 'wl-duty';
const DAYS_KEY = 'wl-duty-days';   // { student_id: 1–5 (จันทร์–ศุกร์) }
export const DUTY_DAYS = ['', 'จ', 'อ', 'พ', 'พฤ', 'ศ'];
export const MIN_ROWS = 22;   // แถวทั้งหมดอย่างน้อย (รวมแถวว่าง) ให้เต็มหน้า A4 แนวนอน

const loadAreas = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const saveAreas = (a) => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* เครื่องไม่ให้จำค่า */ } };
const loadDutyDays = () => { try { return JSON.parse(localStorage.getItem(DAYS_KEY)) || {}; } catch { return {}; } };
const saveDutyDays = (a) => { try { localStorage.setItem(DAYS_KEY, JSON.stringify(a)); } catch { /* */ } };
const forget = (load, save, keys) => { const a = load(); keys.forEach((k) => delete a[k]); save(a); };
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

// บริเวณจากตาราง duty_areas · ยังไม่ได้รัน SQL = null
async function loadArea(db, roomId) {
  try { return { row: (await db.select('duty_areas', { eq: { classroom_id: roomId } }))[0] || null, missing: false }; }
  catch { return { row: null, missing: true }; }
}

// ย้ายค่าที่เคยจำไว้ในเครื่องขึ้นฐานข้อมูล (ครั้งเดียว · สิทธิ์ไม่พอ = ข้าม ยังแสดงค่าในเครื่องไว้)
async function migrateLocal(ctx, room, roster, areaRow) {
  const local = loadDutyDays();
  const todo = roster.filter((s) => s.duty_day == null && Number(local[s.id]) && s.enrollment_id);
  const done = [];
  for (const s of todo) {
    try { const r = await ctx.db.update('enrollments', { id: s.enrollment_id }, { duty_day: Number(local[s.id]) });
      if (r?.length) { s.duty_day = Number(local[s.id]); done.push(s.id); } } catch { /* */ }
  }
  if (done.length) forget(loadDutyDays, saveDutyDays, done);
  const la = loadAreas()[room.id];
  if (la && !areaRow) {
    try { const r = await ctx.db.upsert('duty_areas', [{ classroom_id: room.id, area: la }], 'classroom_id');
      if (r?.length) { forget(loadAreas, saveAreas, [room.id]); return r[0]; } } catch { /* */ }
  }
  return areaRow;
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
  const areaQ = await loadArea(ctx.db, room.id);
  // ฐานข้อมูลมีคอลัมน์ duty_day แล้ว (รัน duty.sql แล้ว) = แถว enrollments มีคีย์ duty_day
  const inDb = !areaQ.missing && roster.every((s) => s.duty_day !== undefined);
  const areaRow = inDb ? await migrateLocal(ctx, room, roster, areaQ.row) : null;
  const hol = dayMapOf(sd.rows);
  const mk = new Map(rows.map((r) => [`${r.student_id}|${r.date}`, r.status]));
  const days = Array.from({ length: nd }, (_, i) => iso(new Date(y, m0, i + 1)));
  const off = (d) => [0, 6].includes(fromIso(d).getDay()) || isHoliday(hol, d);
  const shade = (d) => (off(d) ? ' class="off"' : '');
  const blankDays = days.map((d) => `<td${shade(d)}></td>`).join('');

  const local = loadDutyDays();
  const dutyOf = (s) => Number(inDb ? (s.duty_day ?? local[s.id]) : local[s.id]) || 0;
  const sum = { due: days.map(() => 0), done: days.map(() => 0), sick: 0, leave: 0, absent: 0, duty: 0 };
  const body = roster.map((s, i) => {
    const dd = dutyOf(s);
    const { marks, isDuty, c } = dutyRow((d) => mk.get(`${s.id}|${d}`), days, { onlyAbsent, dutyDay: dd, off });
    isDuty.forEach((on, j) => { if (on) { sum.due[j]++; if (marks[j] === '✓') sum.done[j]++; } });
    ['sick', 'leave', 'absent', 'duty'].forEach((k) => { sum[k] += c[k]; });
    return `<tr><td>${s.number ?? i + 1}</td><td class="l">${esc(fullName(s))}</td>
      <td class="dd-pick" data-sid="${esc(s.id)}" data-eid="${esc(s.enrollment_id ?? '')}" data-v="${dd}" title="คลิกเพื่อเลือกวันเวร (จ อ พ พฤ ศ)">${DUTY_DAYS[dd]}</td>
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
  const area = (inDb ? areaRow?.area : null) ?? loadAreas()[room.id] ?? '';
  const teachers = ctx.homeroomTeachers(room.id);
  const sign = (name, role) => `<div>ลงชื่อ.......................................${esc(role)}<br>(${esc(name || '.......................................')})</div>`;
  return `<div class="a4 land duty" data-store="${inDb ? 'db' : 'local'}">
    <h2>โรงเรียน${esc(ctx.settings.school_name || '')}</h2>
    <div class="duty-l2"><span>บริเวณ</span><span class="duty-area" contenteditable="true" spellcheck="false" data-room="${esc(room.id)}"
      title="คลิกเพื่อพิมพ์บริเวณที่รับผิดชอบ">${esc(area)}</span>
      <span>(นักเรียนชั้น${esc(classLabel(room, ctx.classrooms || []))})</span></div>
    <div class="duty-l3">เดือน <b>${THAI_MONTHS[m0]}</b> พ.ศ. <b>${y + 543}</b></div>
    <table class="month duty-t"><colgroup><col style="width:7mm"><col style="width:47mm"><col style="width:7mm">${days.map(() => '<col>').join('')}<col style="width:6.5mm"><col style="width:6.5mm"><col style="width:6.5mm"><col style="width:8mm"><col style="width:16mm"></colgroup>
      <thead><tr><th>ที่</th><th>ชื่อ-นามสกุล</th><th class="sm">วัน<br>เวร</th>${days.map((d, i) => `<th${shade(d)}>${i + 1}</th>`).join('')}
        <th>ป</th><th>ล</th><th>ข</th><th>รวม</th><th>หมายเหตุ</th></tr></thead>
      <tbody>${body}${blanks}</tbody>${totals}</table>
    <div class="legend">ช่องวันที่ดึงจากเช็กชื่อประจำวัน: ${onlyAbsent ? '' : '/ = มา · ส = สาย · '}ป = ป่วย · ล = ลา · ข = ขาด · ✓ = มาทำเวร (วันเวรที่มาเรียน) · ช่องแรเงา = เสาร์-อาทิตย์/วันหยุด · รวม = จำนวนวันที่ทำเวร · แถวล่าง: มีเวร = คนที่มีเวรวันนั้น · ทำเวร = คนที่มาทำเวร (✓) · รวมทั้งเดือนทำเวร ${sum.duty} ครั้ง</div>
    <div class="sign duty-sign">${(teachers.length ? teachers : [{ full_name: '' }]).map((t) => sign(t.full_name, 'ครูประจำชั้น')).join('')}</div>
    <div class="no-print muted duty-hint">คลิกหลังคำว่า "บริเวณ" เพื่อพิมพ์บริเวณ/อาคารที่รับผิดชอบ · คลิกช่อง "วันเวร" ของแต่ละคนเพื่อเลือกวัน จ อ พ พฤ ศ (คลิกซ้ำเพื่อเปลี่ยน)
      · ${inDb ? 'บันทึกลงฐานข้อมูล ทุกเครื่องเห็นเหมือนกัน (แก้ได้เฉพาะครูประจำชั้นของห้องนี้และผู้ดูแลระบบ)'
        : '<b>ตอนนี้จำไว้ในเครื่องนี้เท่านั้น</b> — ให้ผู้ดูแลระบบรันไฟล์ supabase/duty.sql ใน Supabase หนึ่งครั้ง ทุกเครื่องจะเห็นเหมือนกัน (ค่าที่จำไว้จะย้ายขึ้นฐานข้อมูลเอง)'}</div>
  </div>`;
}

const NO_RIGHT = 'บันทึกไม่ได้: แก้ได้เฉพาะครูประจำชั้นของห้องนี้หรือผู้ดูแลระบบ';
// บริเวณ / วันเวรรายคน → ฐานข้อมูล (หรือจำไว้ในเครื่อง ถ้ายังไม่ได้รัน duty.sql) · onChange = วาดหน้าใหม่ (นับรวมใหม่)
export function wireDuty(paper, ctx, onChange = () => {}) {
  const inDb = paper.querySelector('.a4.duty')?.dataset.store === 'db';
  paper.querySelectorAll('.dd-pick').forEach((td) => td.addEventListener('click', async () => {
    const v = nextDutyDay(td.dataset.v);
    if (inDb && td.dataset.eid) {
      try {
        const r = await ctx.db.update('enrollments', { id: td.dataset.eid }, { duty_day: v || null });
        if (!r?.length) { toast(NO_RIGHT, 'err'); return; }
        forget(loadDutyDays, saveDutyDays, [td.dataset.sid]);
      } catch (e) { toast(e.message || NO_RIGHT, 'err'); return; }
    } else {
      const a = loadDutyDays();
      if (v) a[td.dataset.sid] = v; else delete a[td.dataset.sid];
      saveDutyDays(a);
    }
    onChange();
  }));
  paper.querySelectorAll('.duty-area').forEach((e) => {
    let timer = null;
    const save = async () => {
      const room = e.dataset.room; const v = e.innerText.trim();
      if (!inDb) { const a = loadAreas(); if (v) a[room] = v; else delete a[room]; saveAreas(a); return; }
      try { await ctx.db.upsert('duty_areas', [{ classroom_id: room, area: v }], 'classroom_id'); forget(loadAreas, saveAreas, [room]); }
      catch (err) { toast(err.message || NO_RIGHT, 'err'); }
    };
    e.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(save, 600); });
    e.addEventListener('blur', () => { if (timer) { clearTimeout(timer); timer = null; save(); } });
  });
}
