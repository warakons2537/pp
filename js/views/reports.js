import { esc, $, options, roomName, fullName, levelName, iso, fromIso, daysInMonth, thaiDate, todayIso,
  THAI_MONTHS, THAI_MONTHS_SHORT, STATUS } from '../util.js?v=2569.11.1-63';
import { tabGroups, wireTabGroups } from '../tabs.js?v=2569.11.1-63';
import { getRoster, dropLeft, courseRoster, termRoster, termMonths, termRange, roundsOfTerm, termOfRound, roundInTerm } from '../data.js?v=2569.11.1-63';
import { head, signs, termText } from './report-common.js?v=2569.11.1-63';
import { p5Report, gradesReport, achieveReport, editReport } from './report-grades.js?v=2569.11.1-63';
import { mealsReport } from './report-meals.js?v=2569.11.1-63';
import { remedialReport } from './report-remedial.js?v=2569.11.1-63';
import { homeroomPages, wireHomeroom, termWeeks, mondayOf, weekDays, weeksBetween } from './report-homeroom.js?v=2569.11.1-63';
import { hwFormReport } from './report-hwform.js?v=2569.11.1-63';
import { dutyReport, wireDuty } from './report-duty.js?v=2569.11.1-63';
import { nutritionReport, growthReport, traitReport } from './report-assess.js?v=2569.11.1-63';
import { loadListOpts, listControls, wireListControls, roomsInScope, listGroups, listPages, applyPick, pickerHtml, wirePicker } from './report-list.js?v=2569.11.1-63';

const pref = { tab: 'month', room: null, ym: null, course: null, round: null, wk: null, wk2: null, hwAll: true, hwBlank: false, dutyAbsentOnly: false };   // wk–wk2 = ช่วงสัปดาห์ (วันจันทร์) ของโฮมรูม · hwAll/hwBlank = แบบบันทึกน้ำหนัก-ส่วนสูง   // round = ลำดับในปีการศึกษา 1–8 (ภาค 1 = 1–4 · ภาค 2 = 5–8)
const TABS = { month: 'เวลาเรียนประจำเดือน', term: 'สรุปเวลาเรียนภาคเรียน', course: 'เวลาเรียนรายวิชา (มส)', list: 'รายชื่อนักเรียน', homeroom: 'บันทึกกิจกรรมโฮมรูม', duty: 'เวรประจำวัน', meals: 'อาหารกลางวันประจำเดือน',
  p5: 'ปพ.5 รายวิชา', editlog: 'แก้ผลหลังอนุมัติ', grades: 'ผลการเรียนรายชั้น', remedial: 'ติดตามแก้ 0 ร มส (ม.)', achieve: 'สรุปผลสัมฤทธิ์', growth: 'น้ำหนัก-ส่วนสูงรายภาค', hwform: 'ตารางบันทึกน้ำหนัก-ส่วนสูง', nutrition: 'ภาวะโภชนาการ', traitsum: 'คุณลักษณะ/กิจกรรม' };
const COURSE_TABS = ['course', 'p5', 'editlog'];
// ซ่อนนักเรียนที่ย้ายออกแล้วจากรายงานทุกฉบับ (ค่าเริ่มต้น = ซ่อน) จำไว้ในเครื่องนี้
const HIDE_KEY = 'wl-report-hide-left';
const hideLeft = () => { try { return localStorage.getItem(HIDE_KEY) !== '0'; } catch { return true; } };

export async function render(el, ctx) {
  const rooms = ctx.isAdmin ? ctx.classrooms : (ctx.myClassrooms.length ? ctx.myClassrooms : ctx.classrooms);
  const months = termMonths(ctx.term);
  if (!rooms.length || !months.length) { el.innerHTML = '<h1>รายงาน A4</h1><div class="empty">ยังไม่มีห้องเรียนหรือภาคเรียน</div>'; return; }
  if (!rooms.some((r) => r.id === pref.room)) pref.room = rooms[0].id;
  if (!pref.ym) {
    const now = new Date();
    const cur = months.find((m) => m.y === now.getFullYear() && m.m0 === now.getMonth()) || months.at(-1);
    pref.ym = `${cur.y}-${cur.m0}`;
  }
  // รายงานแก้ผลหลังอนุมัติ: วิชาการ/ผอ. เลือกได้ทุกวิชา (อ่านประวัติได้ทุกวิชาอยู่แล้ว)
  const courses = ctx.isAdmin || (pref.tab === 'editlog' && (ctx.isAcademic || ctx.isDirector)) ? ctx.courses : [...new Set([...ctx.myCourses,
    ...ctx.courses.filter((k) => ctx.myClassrooms.some((c) => c.id === k.classroom_id))])];
  if (!courses.some((k) => k.id === pref.course)) pref.course = courses[0]?.id ?? null;
  if (!pref.round) pref.round = roundsOfTerm(ctx.term?.term || 1)[0];
  const weeks = termWeeks(termRange(ctx.term), todayIso());
  if (!weeks.includes(pref.wk)) pref.wk = weeks.includes(mondayOf(todayIso())) ? mondayOf(todayIso()) : weeks.at(-1);
  if (!weeks.includes(pref.wk2) || pref.wk2 < pref.wk) pref.wk2 = pref.wk;
  const weekOpts = (val) => weeks.map((w, i) => { const d = weekDays(w);
    return `<option value="${w}" ${val === w ? 'selected' : ''}>สัปดาห์ที่ ${i + 1} · ${thaiDate(d[0], true)} – ${thaiDate(d[4], true)}</option>`; }).join('');
  const inFrame = window.self !== window.top;
  const lo = pref.tab === 'list' ? loadListOpts() : null;
  const roomPicker = !lo || lo.scope === 'room';

  el.innerHTML = `
    <div class="page-head"><div><h1>รายงาน A4</h1><p>ดูตัวอย่างหน้ากระดาษ แล้วกดพิมพ์หรือบันทึกเป็น PDF</p></div>
    <div class="row no-print">
      ${COURSE_TABS.includes(pref.tab)
        ? `<label class="field">วิชา<select id="course">${options(courses, pref.course, ctx.courseLabel)}</select></label>`
        : roomPicker ? `<label class="field">ห้อง<select id="room">${options(rooms, pref.room, (r) => `ห้อง ${roomName(r)}`)}</select></label>` : ''}
      ${['month', 'meals', 'duty'].includes(pref.tab) ? `<label class="field">เดือน<select id="ym">${months.map((m) => `<option value="${m.y}-${m.m0}" ${pref.ym === `${m.y}-${m.m0}` ? 'selected' : ''}>${THAI_MONTHS[m.m0]} ${m.y + 543}</option>`).join('')}</select></label>` : ''}
      ${pref.tab === 'homeroom' ? `<label class="field">ตั้งแต่สัปดาห์<select id="wk">${weekOpts(pref.wk)}</select></label>
        <label class="field">ถึงสัปดาห์<select id="wk2">${weekOpts(pref.wk2)}</select></label>` : ''}
      ${['nutrition', 'growth', 'hwform'].includes(pref.tab) ? `<label class="field">ภาคเรียน<select id="hterm">${[1, 2].map((n) => `<option value="${n}" ${termOfRound(pref.round) === n ? 'selected' : ''}>ภาคเรียนที่ ${n}</option>`).join('')}</select></label>
        ${pref.tab === 'nutrition' ? `<label class="field">ครั้งที่<select id="round">${roundsOfTerm(termOfRound(pref.round)).map((n) => `<option value="${n}" ${pref.round === n ? 'selected' : ''}>ครั้งที่ ${roundInTerm(n)}</option>`).join('')}</select></label>` : ''}
        ${pref.tab === 'hwform' ? `<label class="field">ครั้งที่<select id="hwround"><option value="all" ${pref.hwAll ? 'selected' : ''}>ทุกครั้ง (4 หน้า)</option>${roundsOfTerm(termOfRound(pref.round)).map((n) => `<option value="${n}" ${!pref.hwAll && pref.round === n ? 'selected' : ''}>ครั้งที่ ${roundInTerm(n)}</option>`).join('')}</select></label>
          <label class="field" style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="hwblank" ${pref.hwBlank ? 'checked' : ''}>เว้นว่าง (พิมพ์ไปกรอกเอง)</label>` : ''}` : ''}
      ${pref.tab === 'duty' ? `<label class="field" style="flex-direction:row;align-items:center;gap:6px" title="เว้นช่องวันที่มาเรียนไว้ให้ติ๊กการทำเวรเอง"><input type="checkbox" id="dutyabs" ${pref.dutyAbsentOnly ? 'checked' : ''}>แสดงเฉพาะ ป ล ข</label>` : ''}
      <label class="field" style="flex-direction:row;align-items:center;gap:6px" title="ไม่แสดงนักเรียนที่ตั้งสถานะ &quot;ย้ายออก&quot; ไว้ในหน้านักเรียน ในรายงานทุกฉบับ"><input type="checkbox" id="hide-left" ${hideLeft() ? 'checked' : ''}>ซ่อนนักเรียนที่ย้ายออกแล้ว</label>
      <button class="btn btn-primary" id="print">พิมพ์ / บันทึก PDF</button>
      ${inFrame ? '<span class="print-note muted">หน้าทดลองนี้เปิดหน้าต่างพิมพ์ไม่ได้ เมื่อติดตั้งแอปจริงจะพิมพ์ได้ทันที</span>' : ''}
    </div></div>
    ${tabGroups([['ธุรการ', 'daily', ['month', 'term', 'course', 'list', 'homeroom', 'duty', 'meals']], ['ปพ.5', 'scores', ['p5', 'grades', 'achieve', 'remedial', 'editlog']], ['สุขภาพ / คุณลักษณะ', 'health', ['growth', 'hwform', 'nutrition', 'traitsum']]]
    .map(([label, ic, keys]) => ({ label, icon: ic, tabs: keys.map((k) => ({ key: k, label: esc(TABS[k]) })) })), pref.tab, 'tab', 'no-print')}
    ${lo ? listControls(rooms, lo) : ''}
    <div class="card print-area" style="background:var(--paper)"><div class="a4-scroll" id="paper"><p class="muted">กำลังจัดหน้า…</p></div></div>`;

  el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { pref.tab = b.dataset.tab; render(el, ctx); }));
  wireTabGroups(el);
  $('#room', el)?.addEventListener('change', (e) => { pref.room = e.target.value; render(el, ctx); });
  $('#ym', el)?.addEventListener('change', (e) => { pref.ym = e.target.value; render(el, ctx); });
  $('#course', el)?.addEventListener('change', (e) => { pref.course = e.target.value; render(el, ctx); });
  $('#wk', el)?.addEventListener('change', (e) => { pref.wk = e.target.value; render(el, ctx); });
  $('#wk2', el)?.addEventListener('change', (e) => { pref.wk2 = e.target.value; render(el, ctx); });
  $('#hterm', el)?.addEventListener('change', (e) => { pref.round = roundsOfTerm(e.target.value)[0]; render(el, ctx); });
  $('#hwround', el)?.addEventListener('change', (e) => { pref.hwAll = e.target.value === 'all'; if (!pref.hwAll) pref.round = Number(e.target.value); render(el, ctx); });
  $('#dutyabs', el)?.addEventListener('change', (e) => { pref.dutyAbsentOnly = e.target.checked; render(el, ctx); });
  $('#hwblank', el)?.addEventListener('change', (e) => { pref.hwBlank = e.target.checked; render(el, ctx); });
  $('#round', el)?.addEventListener('change', (e) => { pref.round = Number(e.target.value); render(el, ctx); });
  $('#hide-left', el).addEventListener('change', (e) => { try { localStorage.setItem(HIDE_KEY, e.target.checked ? '1' : '0'); } catch { /* */ } render(el, ctx); });
  $('#print', el).addEventListener('click', () => window.print());

  const paper = $('#paper', el);
  const rc = hideLeft() ? { ...ctx, hideLeft: true } : ctx;   // รายงานทุกฉบับ: ซ่อนนักเรียนที่ย้ายออกแล้ว
  const room = ctx.classroomById[pref.room];
  if (pref.tab === 'month') paper.innerHTML = await monthReport(rc, room);
  else if (pref.tab === 'homeroom') { paper.innerHTML = await homeroomPages(rc, room, weeksBetween(weeks, pref.wk, pref.wk2)); wireHomeroom(paper); }
  else if (pref.tab === 'duty') { const draw = async () => { paper.innerHTML = await dutyReport(rc, room, pref.ym, { onlyAbsent: pref.dutyAbsentOnly }); wireDuty(paper, rc, draw); }; await draw(); }
  else if (pref.tab === 'meals') paper.innerHTML = await mealsReport(rc, room, pref.ym);
  else if (pref.tab === 'term') paper.innerHTML = await termReport(rc, room, months);
  else if (pref.tab === 'course') paper.innerHTML = pref.course ? await courseReport(rc, ctx.courseById[pref.course]) : '<div class="empty">ยังไม่มีรายวิชา</div>';
  else if (pref.tab === 'p5') paper.innerHTML = pref.course ? await p5Report(rc, ctx.courseById[pref.course]) : '<div class="empty">ยังไม่มีรายวิชา</div>';
  else if (pref.tab === 'editlog') paper.innerHTML = pref.course ? await editReport(rc, ctx.courseById[pref.course]) : '<div class="empty">ยังไม่มีรายวิชา</div>';
  else if (pref.tab === 'grades') paper.innerHTML = await gradesReport(rc, room);
  else if (pref.tab === 'remedial') paper.innerHTML = await remedialReport(rc, room);
  else if (pref.tab === 'achieve') paper.innerHTML = await achieveReport(rc, room);
  else if (pref.tab === 'hwform') paper.innerHTML = await hwFormReport(rc, room, termOfRound(pref.round), { round: pref.hwAll ? null : pref.round, blank: pref.hwBlank });
  else if (pref.tab === 'growth') paper.innerHTML = await growthReport(rc, room, termOfRound(pref.round));
  else if (pref.tab === 'nutrition') paper.innerHTML = await nutritionReport(rc, room, pref.round);
  else if (pref.tab === 'traitsum') paper.innerHTML = await traitReport(rc, room);
  else {
    const entries = await listEntries(rc, rooms, lo);
    const draw = () => { paper.innerHTML = listPages(rc, listGroups(applyPick(entries, lo), lo), lo); };
    wireListControls(el, lo, (_, full) => (full ? render(el, ctx) : draw()));
    const pick = $('#lo-pick', el);
    if (pick) { pick.innerHTML = pickerHtml(entries, lo); wirePicker(pick, lo, draw); }
    draw();
  }
}

// ---------- 1) เวลาเรียนประจำเดือน ----------
async function monthReport(ctx, room) {
  const [y, m0] = pref.ym.split('-').map(Number);
  const nd = daysInMonth(y, m0);
  const from = iso(new Date(y, m0, 1)); const to = iso(new Date(y, m0, nd));
  const [roster, rows] = await Promise.all([
    getRoster(ctx.db, room.id, { from, to }).then((r) => dropLeft(ctx, r)),
    ctx.db.select('daily_attendance', { eq: { classroom_id: room.id }, gte: { date: from }, lte: { date: to } }),
  ]);
  const mk = new Map(rows.map((r) => [`${r.student_id}|${r.date}`, r.status]));
  const schoolDays = [...new Set(rows.map((r) => r.date))].length;
  const days = Array.from({ length: nd }, (_, i) => iso(new Date(y, m0, i + 1)));
  const wk = (d) => [0, 6].includes(fromIso(d).getDay());
  let tot = { came: 0, sick: 0, leave: 0, absent: 0 };
  const body = roster.map((s) => {
    const c = { came: 0, sick: 0, leave: 0, absent: 0 };
    const cells = days.map((d) => { const st = mk.get(`${s.id}|${d}`); if (st) { if (st === 'present' || st === 'late') c.came++; else c[st]++; }
      return `<td style="${wk(d) ? 'background:#eee' : ''}">${st ? STATUS[st].mark : ''}</td>`; }).join('');
    Object.keys(tot).forEach((k) => { tot[k] += c[k]; });
    const pct = schoolDays ? (100 * c.came / schoolDays) : null;
    return `<tr class="${pct !== null && pct < 80 ? 'risk' : ''}"><td>${s.number ?? ''}</td><td class="l">${esc(fullName(s))}</td>${cells}
      <td>${c.came}</td><td>${c.sick}</td><td>${c.leave}</td><td>${c.absent}</td><td>${pct === null ? '-' : pct.toFixed(1)}</td></tr>`;
  }).join('');
  const dayTotals = days.map((d) => `<td>${roster.filter((s) => ['present', 'late'].includes(mk.get(`${s.id}|${d}`))).length || ''}</td>`).join('');
  return `<div class="a4 land" style="font-size:13px">
    ${head(ctx, `บันทึกเวลาเรียน ชั้น${levelName(room.level)}/${room.room}`, `ประจำเดือน${THAI_MONTHS[m0]} พ.ศ. ${y + 543} · ${termText(ctx)}`)}
    <table class="month"><colgroup><col style="width:7mm"><col style="width:46mm">${days.map(() => '<col>').join('')}<col style="width:8mm"><col style="width:8mm"><col style="width:8mm"><col style="width:8mm"><col style="width:11mm"></colgroup><thead><tr><th rowspan="2">ที่</th><th rowspan="2" class="l">ชื่อ-สกุล</th><th colspan="${nd}">วันที่</th>
      <th rowspan="2">มา</th><th rowspan="2">ป่วย</th><th rowspan="2">ลา</th><th rowspan="2">ขาด</th><th rowspan="2">ร้อยละ</th></tr>
      <tr>${days.map((d, i) => `<th style="${wk(d) ? 'background:#eee' : ''}">${i + 1}</th>`).join('')}</tr></thead>
      <tbody>${body}<tr><td colspan="2" class="l"><b>มาเรียน (คน)</b></td>${dayTotals}<td>${tot.came}</td><td>${tot.sick}</td><td>${tot.leave}</td><td>${tot.absent}</td><td></td></tr></tbody></table>
    <div class="legend">/ = มา · ส = สาย (นับว่ามา) · ป = ป่วย · ล = ลา · ข = ขาด · วันเปิดเรียนในเดือนนี้ ${schoolDays} วัน · แถวสีแดง = มาเรียนต่ำกว่าร้อยละ 80</div>
    ${signs(ctx, room, [{ name: ctx.settings.director_name, role: ctx.settings.director_title || 'ผู้อำนวยการโรงเรียน' }])}
  </div>`;
}

// ---------- 2) สรุปเวลาเรียนภาคเรียน ----------
async function termReport(ctx, room, months) {
  const range = termRange(ctx.term);
  const [roster, rows, summary] = await Promise.all([
    termRoster(ctx, room),
    ctx.db.select('daily_attendance', { eq: { classroom_id: room.id }, gte: { date: range.from }, lte: { date: range.to } }),
    ctx.db.rpc('daily_attendance_summary', { cid: room.id, d_from: range.from, d_to: range.to }),
  ]);
  const sum = Object.fromEntries(summary.map((s) => [s.student_id, s]));
  const monthKey = (d) => d.slice(0, 7);
  const came = {};
  for (const r of rows) if (r.status === 'present' || r.status === 'late') {
    const k = `${r.student_id}|${monthKey(r.date)}`; came[k] = (came[k] || 0) + 1;
  }
  const ymKey = (m) => `${m.y}-${String(m.m0 + 1).padStart(2, '0')}`;
  const daysPerMonth = Object.fromEntries(months.map((m) => [ymKey(m), new Set(rows.filter((r) => monthKey(r.date) === ymKey(m)).map((r) => r.date)).size]));
  const risk = summary.filter((s) => s.pct !== null && s.pct < 80).length;
  return `<div class="a4">
    ${head(ctx, `สรุปเวลาเรียน ชั้น${levelName(room.level)}/${room.room}`, termText(ctx))}
    <table><thead><tr><th rowspan="2">ที่</th><th rowspan="2" class="l">ชื่อ-สกุล</th><th colspan="${months.length}">จำนวนวันมาเรียน</th><th colspan="3">รวมทั้งภาคเรียน</th></tr>
      <tr>${months.map((m) => `<th>${THAI_MONTHS_SHORT[m.m0]}</th>`).join('')}<th>เต็ม</th><th>มา</th><th>ร้อยละ</th></tr>
      <tr><td></td><td class="l">วันเปิดเรียน</td>${months.map((m) => `<td>${daysPerMonth[ymKey(m)] || '-'}</td>`).join('')}<td colspan="3"></td></tr></thead>
      <tbody>${roster.map((s) => { const x = sum[s.id] || {}; const c = (x.present || 0) + (x.late || 0);
        return `<tr class="${x.pct !== null && x.pct < 80 ? 'risk' : ''}"><td>${s.number ?? ''}</td><td class="l">${esc(fullName(s))}</td>
          ${months.map((m) => `<td>${came[`${s.id}|${ymKey(m)}`] || (daysPerMonth[ymKey(m)] ? 0 : '-')}</td>`).join('')}
          <td>${x.school_days ?? 0}</td><td>${c}</td><td>${x.pct == null ? '-' : Number(x.pct).toFixed(2)}</td></tr>`; }).join('')}</tbody></table>
    <div class="legend">นักเรียนมาเรียนต่ำกว่าร้อยละ 80: ${risk} คน (แถวสีแดง) · ข้อมูล ณ ${esc(thaiDate(todayIso()))}</div>
    ${signs(ctx, room, [{ name: ctx.settings.academic_head_name, role: 'หัวหน้างานวิชาการ' }, { name: ctx.settings.director_name, role: ctx.settings.director_title || 'ผู้อำนวยการโรงเรียน' }])}
  </div>`;
}

// ---------- 3) เวลาเรียนรายวิชา ----------
async function courseReport(ctx, course) {
  const [roster, summary] = await Promise.all([
    courseRoster(ctx, course),
    ctx.db.rpc('course_attendance_summary', { crs: course.id }),
  ]);
  const sum = Object.fromEntries(summary.map((s) => [s.student_id, s]));
  const total = Math.max(0, ...summary.map((x) => x.total_periods ?? 0));
  const bad = summary.filter((s) => s.below_80).length;
  const room = course.classroom;
  return `<div class="a4">
    ${head(ctx, 'สรุปเวลาเรียนรายวิชา', `${course.subject?.code} ${course.subject?.name} · ชั้น${levelName(room.level)}/${room.room} · ${termText(ctx)}`)}
    <table><thead><tr><th>ที่</th><th>เลขประจำตัว</th><th class="l">ชื่อ-สกุล</th><th>คาบที่มา</th><th>คาบทั้งหมด</th><th>ร้อยละ</th><th>ผล</th></tr></thead>
      <tbody>${roster.map((s) => { const x = sum[s.id] || {};
        return `<tr class="${x.below_80 ? 'risk' : ''}"><td>${s.number ?? ''}</td><td>${esc(s.student_code ?? '')}</td><td class="l">${esc(fullName(s))}</td>
          <td>${x.attended ?? 0}</td><td>${x.total_periods ?? total}</td><td>${x.pct == null ? '-' : Number(x.pct).toFixed(2)}</td>
          <td>${total ? (x.below_80 ? 'มส' : 'มีสิทธิ์สอบ') : '-'}</td></tr>`; }).join('')}</tbody></table>
    <div class="legend">เกณฑ์: ต้องมีเวลาเรียนไม่น้อยกว่าร้อยละ 80 ของเวลาเรียนทั้งหมด · ไม่มีสิทธิ์สอบ (มส) ${bad} คน · เช็กชื่อแล้ว ${total} คาบ</div>
    ${signs(null, null, [...(course.teachers.length ? course.teachers : [{ full_name: '' }]).map((t) => ({ name: t.full_name, role: 'ครูผู้สอน' })),
      { name: ctx.settings.academic_head_name, role: 'หัวหน้างานวิชาการ' }])}
  </div>`;
}

// ---------- 4) รายชื่อนักเรียน (ห้องเดียว / ทั้งชั้น / ทุกระดับ + ช่องว่างปรับได้) ----------
async function listEntries(ctx, rooms, o) {
  const picked = roomsInScope(rooms, o.scope, pref.room);
  return Promise.all(picked.map(async (room) => ({ room, roster: await termRoster(ctx, room) })));
}
