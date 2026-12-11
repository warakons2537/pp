// =====================================================================
//  แบบบันทึกการจัดกิจกรรมโฮมรูม (รายสัปดาห์ จันทร์–ศุกร์) — A4 แนวตั้ง 1 หน้า
//  ตามแบบของงานระบบการดูแลช่วยเหลือนักเรียน กลุ่มบริหารกิจการนักเรียน
//  - จำนวนนักเรียนทั้งหมด/ชาย/หญิง = รายชื่อในสัปดาห์นั้น
//  - เข้าร่วม = มา + สาย · ไม่เข้าร่วม = ป่วย + ลา + ขาด (จากเช็กชื่อประจำวัน) · วันที่ยังไม่เช็กชื่อเว้นว่างให้เขียนเอง
//  - ครั้งที่ = ลำดับวันที่เช็กชื่อแล้วในภาคเรียน · วันหยุด (ตั้งค่าระบบ → วันหยุด) แสดงชื่อวันหยุดแทน
//  - บันทึกเพิ่มเติม ใส่รายชื่อคนที่ไม่เข้าร่วมให้อัตโนมัติ
//  - เรื่อง/ผลที่ได้รับ/บันทึกเพิ่มเติม/น่าพอใจ พิมพ์บนหน้ากระดาษได้เลย จำไว้ในเครื่องนี้ (localStorage) ไม่ลงฐานข้อมูล
// =====================================================================
import { esc, iso, fromIso, fullName, THAI_MONTHS } from '../util.js?v=2569.11.1-61';
import { getRoster, dropLeft, enrolledOn, termRange } from '../data.js?v=2569.11.1-61';
import { loadSchoolDays, dayMapOf, isHoliday } from '../holidays.js?v=2569.11.1-61';
import { termText } from './report-common.js?v=2569.11.1-61';

const DAY_NAMES = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const NOT_JOIN = { sick: 'ป่วย', leave: 'ลา', absent: 'ขาด' };
const KEY = 'wl-homeroom';

// วันจันทร์ของสัปดาห์ที่มีวันนั้น (เสาร์-อาทิตย์ = สัปดาห์ถัดไป)
export function mondayOf(d) {
  const x = fromIso(d); const w = x.getDay();
  x.setDate(x.getDate() + (w === 0 ? 1 : w === 6 ? 2 : 1 - w));
  return iso(x);
}
const addDays = (d, n) => { const x = fromIso(d); x.setDate(x.getDate() + n); return iso(x); };
export const weekDays = (monday) => Array.from({ length: 5 }, (_, i) => addDays(monday, i));
// สัปดาห์ทั้งหมดของภาคเรียน (จันทร์) ไม่เกินสัปดาห์ของ upTo
export function termWeeks(range, upTo) {
  const out = []; const last = mondayOf(upTo < range.to ? upTo : range.to);
  for (let m = mondayOf(range.from); m <= last; m = addDays(m, 7)) out.push(m);
  return out.length ? out : [mondayOf(range.from)];
}

// จำนวนนักเรียน ชาย/หญิง
export function genderCounts(roster) {
  return { total: roster.length, m: roster.filter((s) => s.gender === 'ช').length, f: roster.filter((s) => s.gender === 'ญ').length };
}

// สรุปของแต่ละวัน: checked = เช็กชื่อแล้ว · join/notJoin = จำนวนคน · absentees = รายชื่อไม่เข้าร่วม
export function dayStats(roster, rows, date) {
  const today = rows.filter((r) => r.date === date);
  if (!today.length) return { checked: false, join: null, notJoin: null, absentees: [] };
  const st = new Map(today.map((r) => [r.student_id, r.status]));
  const here = roster.filter((s) => enrolledOn(s, date));
  const absentees = here.filter((s) => NOT_JOIN[st.get(s.id)]).map((s) => ({ number: s.number, name: fullName(s), status: st.get(s.id) }));
  return { checked: true, join: here.filter((s) => ['present', 'late'].includes(st.get(s.id))).length, notJoin: absentees.length, absentees };
}

// ครั้งที่ = ลำดับของวันที่เช็กชื่อแล้วในภาคเรียน
export function sessionNo(checkedDates, date) {
  const sorted = [...new Set(checkedDates)].sort();
  const i = sorted.indexOf(date);
  return i < 0 ? null : i + 1;
}

export const absenteeText = (list) => list.length
  ? `ไม่เข้าร่วม: ${list.map((a) => `${a.number ?? ''} ${a.name} (${NOT_JOIN[a.status]})`.trim()).join(', ')}` : '';

// ---------- บันทึกที่ครูพิมพ์ (จำไว้ในเครื่อง) ----------
const loadNotes = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const saveNotes = (n) => { try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* เครื่องไม่ให้จำค่า */ } };

export async function homeroomReport(ctx, room, monday, { sign: withSign = true, hint = true } = {}) {
  const days = weekDays(monday);
  const range = termRange(ctx.term);
  const [roster, weekRows, termRows, sd] = await Promise.all([
    getRoster(ctx.db, room.id, { from: days[0], to: days[4] }).then((r) => dropLeft(ctx, r)),
    ctx.db.select('daily_attendance', { eq: { classroom_id: room.id }, gte: { date: days[0] }, lte: { date: days[4] } }),
    ctx.db.select('daily_attendance', { eq: { classroom_id: room.id }, gte: { date: range.from }, lte: { date: days[4] } }),
    loadSchoolDays(ctx.db, days[0], days[4]),
  ]);
  const hol = dayMapOf(sd.rows);
  const checkedDates = termRows.map((r) => r.date);
  const g = genderCounts(roster);
  const notes = loadNotes();
  const k = (d) => `${room.id}|${d}`;
  const ed = (d, f, cls = '') => `<div class="hr-ed ${cls}" contenteditable="true" spellcheck="false" data-k="${esc(k(d))}" data-f="${f}">${esc(notes[k(d)]?.[f] || '')}</div>`;
  const tick = (d, v) => `<td class="hr-tick" data-k="${esc(k(d))}" data-v="${v}" title="คลิกเพื่อทำเครื่องหมาย">${notes[k(d)]?.ok === v ? '✓' : ''}</td>`;

  const body = days.map((d) => {
    const x = fromIso(d);
    const off = isHoliday(hol, d);
    const s = dayStats(roster, weekRows, d);
    const no = s.checked ? sessionNo(checkedDates, d) : null;
    const dateCell = `<div>วัน${DAY_NAMES[x.getDay()]}</div><div>ที่ ${x.getDate()}</div><div>${THAI_MONTHS[x.getMonth()]}</div><div>พ.ศ. ${x.getFullYear() + 543}</div>`;
    if (off) {
      return `<tr class="hr-main"><td>-</td><td class="hr-date">${dateCell}</td>
        <td colspan="6" class="hr-off">วันหยุด: ${esc(hol.get(d).name || '')}</td></tr>`;
    }
    const auto = absenteeText(s.absentees);
    return `<tr class="hr-main"><td>${no ?? ''}</td><td class="hr-date">${dateCell}</td>
        <td class="hr-txt">${ed(d, 'topic')}</td><td class="hr-txt">${ed(d, 'result')}</td>
        <td class="hr-n">${s.join ?? ''}</td><td class="hr-n">${s.notJoin ?? ''}</td>${tick(d, 'good')}${tick(d, 'bad')}</tr>
      <tr class="hr-note"><td colspan="8"><div class="hr-lines"><span class="hr-lbl">บันทึกเพิ่มเติม</span>${auto ? `<span class="hr-auto">${esc(auto)}</span>` : ''}${ed(d, 'note')}</div></td></tr>`;
  }).join('');

  const teachers = ctx.homeroomTeachers(room.id);
  const sign = (name, role) => `<div>ลงชื่อ.......................................${esc(role)}<br>(${esc(name || '.......................................')})</div>`;
  const first = thaiShort(days[0]); const last = thaiShort(days[4]);
  return `<div class="a4 homeroom">
    <div class="hr-head"><img src="img/school-emblem.png" alt="" class="hr-logo">
      <div><h2>แบบบันทึกการจัดกิจกรรมโฮมรูม</h2>
      <div class="sub">งานระบบการดูแลช่วยเหลือนักเรียน กลุ่มบริหารกิจการนักเรียน โรงเรียน${esc(ctx.settings.school_name || '')}</div></div></div>
    <div class="hr-info"><span>ชั้น <b>${esc(room.level)}/${esc(room.room)}</b></span>
      <span>จำนวนนักเรียนทั้งหมด <b>${g.total}</b> คน</span><span>ชาย <b>${g.m}</b> คน</span><span>หญิง <b>${g.f}</b> คน</span></div>
    <div class="hr-info small"><span>สัปดาห์ ${esc(first)} – ${esc(last)}</span><span>${esc(termText(ctx))}</span></div>
    <table class="hr"><colgroup><col style="width:11mm"><col style="width:25mm"><col><col><col style="width:12mm"><col style="width:12mm"><col style="width:11mm"><col style="width:11mm"></colgroup>
      <thead><tr><th rowspan="2">ครั้งที่</th><th rowspan="2">วัน/เดือน/ปี</th><th rowspan="2">เรื่อง / หัวข้อ / ข้อมูล<br>ในการจัดกิจกรรม</th>
        <th rowspan="2">ผลที่ได้รับหรือคาดว่าจะได้รับ<br>จากการจัดกิจกรรม</th><th colspan="2">จำนวนนักเรียน (คน)</th><th colspan="2">ผลของการจัดกิจกรรมฯ</th></tr>
      <tr><th class="sm">เข้าร่วม</th><th class="sm">ไม่<br>เข้าร่วม</th><th class="sm">น่า<br>พอใจ</th><th class="sm">ไม่น่า<br>พอใจ</th></tr></thead>
      <tbody>${body}</tbody></table>
    ${withSign ? `<div class="sign hr-sign">${(teachers.length ? teachers : [{ full_name: '' }]).map((t) => sign(t.full_name, 'ครูประจำชั้น')).join('')}
      ${sign(ctx.settings.director_name, ctx.settings.director_title || 'ผู้อำนวยการโรงเรียน')}</div>` : ''}
    ${hint ? `<div class="no-print hr-hint muted">จำนวนเข้าร่วม/ไม่เข้าร่วมดึงจากเช็กชื่อประจำวัน (มา+สาย = เข้าร่วม · ป่วย ลา ขาด = ไม่เข้าร่วม) · คลิกช่องเรื่อง ผลที่ได้รับ และบันทึกเพิ่มเติมเพื่อพิมพ์ คลิกช่องน่าพอใจ/ไม่น่าพอใจเพื่อติ๊ก · ข้อความที่พิมพ์จำไว้ในเครื่องนี้ · พิมพ์หลายสัปดาห์ = ลงชื่อเฉพาะสัปดาห์สุดท้าย</div>` : ''}
  </div>`;
}
// พิมพ์หลายสัปดาห์ต่อกัน (หน้าละสัปดาห์) · ช่องลงชื่ออยู่เฉพาะสัปดาห์สุดท้าย
export const weeksBetween = (weeks, from, to) => { const [a, b] = from <= to ? [from, to] : [to, from]; return weeks.filter((w) => w >= a && w <= b); };
export async function homeroomPages(ctx, room, mondays) {
  const pages = await Promise.all(mondays.map((m, i) => homeroomReport(ctx, room, m, { sign: i === mondays.length - 1, hint: i === 0 })));
  return pages.join('');
}
const thaiShort = (d) => { const x = fromIso(d); return `${x.getDate()} ${THAI_MONTHS[x.getMonth()]} ${x.getFullYear() + 543}`; };

// ช่องที่พิมพ์/ติ๊กบนหน้ากระดาษ → จำไว้ในเครื่อง
export function wireHomeroom(paper) {
  const put = (key, f, v) => { const n = loadNotes(); n[key] = { ...(n[key] || {}), [f]: v }; if (!v) delete n[key][f]; if (!Object.keys(n[key]).length) delete n[key]; saveNotes(n); };
  paper.querySelectorAll('.hr-ed').forEach((e) => e.addEventListener('input', () => put(e.dataset.k, e.dataset.f, e.innerText.trim())));
  paper.querySelectorAll('.hr-tick').forEach((td) => td.addEventListener('click', () => {
    const on = td.textContent !== '✓';
    paper.querySelectorAll(`.hr-tick[data-k="${CSS.escape(td.dataset.k)}"]`).forEach((o) => { o.textContent = ''; });
    if (on) td.textContent = '✓';
    put(td.dataset.k, 'ok', on ? td.dataset.v : '');
  }));
}
