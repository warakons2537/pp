// =====================================================================
//  ตารางบันทึกน้ำหนัก-ส่วนสูง (แบบของโรงเรียน) — A4 แนวตั้ง หน้าละ 1 ครั้ง
//  หัว: ชั้น · ภาคเรียน/ปีการศึกษา · ครั้งที่ · วันที่บันทึก
//  ตาราง: เลขที่ | ชื่อ-สกุล | น้ำหนัก (กก.) | ส่วนสูง (ซม.) | หมายเหตุ · ลงชื่อครูประจำชั้น + ผู้อำนวยการ
//  ใส่ค่าที่บันทึกในหน้า "น้ำหนัก-ส่วนสูง" ให้เอง หรือเลือก "เว้นว่าง" เพื่อพิมพ์ไปกรอกด้วยมือ
// =====================================================================
import { esc, fullName, levelName, thaiDate } from '../util.js?v=2569.11.1-60';
import { getRoster, dropLeft, inTermList, roundsOfTerm, roundInTerm } from '../data.js?v=2569.11.1-60';

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
// 45.00 → 45 · 45.50 → 45.5
export const fmt = (v) => { const n = num(v); return n === null || Number.isNaN(n) ? '' : String(Math.round(n * 10) / 10); };

// วันที่บันทึกของครั้งนั้น = วันที่ที่ชั่งมากที่สุด
export function roundDate(rows) {
  const cnt = {};
  rows.forEach((r) => { if (r.measured_on) cnt[r.measured_on] = (cnt[r.measured_on] || 0) + 1; });
  return Object.entries(cnt).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || null;
}

// ชื่อชั้น: มัธยมศึกษาปีที่ 2 · ถ้าระดับนี้มีหลายห้องต่อท้าย /ห้อง
export const classLabel = (room, rooms = []) =>
  `${levelName(room.level)}${rooms.filter((r) => r.level === room.level && r.academic_year === room.academic_year).length > 1 ? `/${room.room}` : ''}`;

export async function hwFormReport(ctx, room, termNo, { round = null, blank = false } = {}) {
  const rounds = round ? [round] : roundsOfTerm(termNo);
  const term = ctx.terms?.find((t) => t.academic_year === room.academic_year && t.term === Number(termNo)) || { ...ctx.term, term: Number(termNo) };
  const everyone = dropLeft(ctx, await getRoster(ctx.db, room.id, { includeLeft: true }));
  const ids = everyone.map((s) => s.id);
  const rows = ids.length ? await ctx.db.select('health_measurements', { in: { student_id: ids }, eq: { academic_year: room.academic_year } }) : [];
  const by = new Map(rows.map((r) => [`${r.student_id}|${r.round}`, r]));
  const roster = everyone.filter((s) => inTermList(s, term) || rounds.some((n) => by.has(`${s.id}|${n}`)));
  const teachers = ctx.homeroomTeachers(room.id);
  const signer = (name, role) => `<div>ลงชื่อ...............................................<br>(${esc(name || '...............................................')})<br>${esc(role)}</div>`;
  const signs = `<div class="hw-sign">${(teachers.length ? teachers : [{ full_name: '' }]).map((t) => signer(t.full_name, 'ครูประจำชั้น')).join('')}
    ${signer(ctx.settings.director_name, ctx.settings.director_title || 'ผู้อำนวยการโรงเรียน')}</div>`;
  const cls = classLabel(room, ctx.classrooms);

  return rounds.map((n) => {
    const mine = rows.filter((r) => Number(r.round) === n);
    const date = blank ? null : roundDate(mine);
    const body = roster.map((s) => {
      const m = blank ? null : by.get(`${s.id}|${n}`);
      const note = s.enroll_status === 'left' || (s.left_on && date && s.left_on < date) ? 'ย้ายออก' : '';
      return `<tr><td>${s.number ?? ''}</td><td class="l">${esc(fullName(s))}</td><td>${fmt(m?.weight_kg)}</td><td>${fmt(m?.height_cm)}</td><td>${note}</td></tr>`;
    }).join('');
    return `<div class="a4 hwform">
      <h2>ตารางบันทึกน้ำหนัก-ส่วนสูง ของนักเรียนชั้น${esc(cls)}</h2>
      <div class="hw-l2" style="font-weight:700">ภาคเรียนที่ ${Number(termNo)}<span class="gap"></span>ปีการศึกษา ${esc(room.academic_year ?? ctx.term?.academic_year ?? '')}</div>
      <div class="hw-l2"><b>ครั้งที่</b>.........${roundInTerm(n)}.........<span class="gap"></span><b>วันที่บันทึก</b>......${date ? esc(thaiDate(date, true)) : '..............................'}..........</div>
      <table class="hw"><colgroup><col style="width:17mm"><col><col style="width:21mm"><col style="width:21mm"><col style="width:33mm"></colgroup>
        <thead><tr><th>เลขที่</th><th>ชื่อ-สกุล</th><th>น้ำหนัก<br>(กก.)</th><th>ส่วนสูง<br>(ซม.)</th><th>หมายเหตุ</th></tr></thead>
        <tbody>${body}</tbody></table>
      ${signs}
    </div>`;
  }).join('');
}
