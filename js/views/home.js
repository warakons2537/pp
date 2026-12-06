import { esc, roomName, thaiDate, todayIso, fullName, iso, fromIso, THAI_DOW, levelName } from '../util.js?v=2569.11.1-57';
import { getRoster, termRange } from '../data.js?v=2569.11.1-57';
import { icon } from '../icons.js?v=2569.11.1-57';
import { MENU_ORDER, plain, hasNoDuties } from '../menus.js?v=2569.11.1-57';
import { loadSchoolDays, KIND_SHORT } from '../holidays.js?v=2569.11.1-57';
import { tick, rings, ripple } from '../fx.js?v=2569.11.1-57';

export async function render(el, ctx) {
  const { db } = ctx;
  if (!ctx.term || !ctx.classrooms.length) {
    el.innerHTML = `
      <div class="page-head"><div><h1>เริ่มต้นใช้งาน</h1><p>ระบบยังไม่มีภาคเรียนหรือห้องเรียน ทำตามลำดับนี้ครั้งเดียว</p></div></div>
      <div class="card"><ol class="small" style="margin:0;padding-left:20px;line-height:2">
        <li>ผู้ดูแลระบบเปิด "ตั้งค่าระบบ" กรอกข้อมูลโรงเรียน และเพิ่มภาคเรียนปัจจุบัน</li>
        <li>นำเข้ารายชื่อนักเรียนจากไฟล์ DMC ที่หน้า "นักเรียน" ระบบจะสร้างห้องให้เอง</li>
        <li>อนุมัติบัญชีครู แล้วกำหนดครูประจำชั้นของแต่ละห้อง</li>
        <li>เพิ่มรายวิชา เปิดสอน และกำหนดครูผู้สอน</li>
      </ol>${ctx.isAdmin ? '<div><a class="btn btn-primary" href="#setup">ไปที่ตั้งค่าระบบ</a></div>' : '<p class="muted">กรุณาแจ้งผู้ดูแลระบบ</p>'}</div>`;
    return;
  }

  const today = todayIso();
  const range = termRange(ctx.term);
  const since = iso(new Date(fromIso(today).getTime() - 40 * 86400000));
  const rooms = ctx.myClassrooms;
  const cards = await Promise.all(rooms.map(async (c) => {
    const [roster, recent, summary, mealRows] = await Promise.all([
      getRoster(db, c.id),
      db.select('daily_attendance', { eq: { classroom_id: c.id }, gte: { date: since }, lte: { date: today } }),
      db.rpc('daily_attendance_summary', { cid: c.id, d_from: range.from, d_to: range.to }),
      ctx.menus.has('meals') ? db.select('meal_checks', { eq: { classroom_id: c.id }, gte: { date: today }, lte: { date: today } }).catch(() => []) : [],
    ]);
    const todayRows = recent.filter((r) => r.date === today);
    const days = [...new Set(recent.map((r) => r.date))].sort().slice(-10);
    const series = days.map((d) => { const rs = recent.filter((r) => r.date === d);
      return { d, pct: rs.length ? Math.round(100 * rs.filter((r) => r.status === 'present' || r.status === 'late').length / rs.length) : 0 }; });
    const risk = summary.filter((s) => s.pct !== null && s.pct < 80).map((s) => ({ ...s, st: roster.find((r) => r.id === s.student_id) })).filter((s) => s.st);
    return { c, roster, todayRows, series, risk, absent: todayRows.filter((r) => r.status === 'absent').length, meal: mealRows.filter((r) => r.status === 'ate').length, mealMarked: mealRows.length };
  }));

  const pendingRem = ctx.isAdmin && ctx.menus.has('remedial') ? await db.select('remedial_cases', { eq: { status: 'submitted' } }).then((r) => r.length).catch(() => 0) : 0;
  // วันนี้เป็นวันหยุด/วันสำคัญที่ผู้ดูแลระบบแจ้งไว้หรือไม่ (วันหยุด = ไม่ต้องเตือนให้เช็กชื่อ/อาหาร)
  const todayDay = (await loadSchoolDays(db, today, today)).rows[0] || null;
  const holidayToday = todayDay?.kind === 'holiday';
  const notChecked = holidayToday ? [] : cards.filter((x) => x.roster.length && x.todayRows.length < x.roster.length);
  const riskAll = cards.flatMap((x) => x.risk.map((r) => ({ ...r, room: x.c })));
  const d = fromIso(today);
  const greet = ctx.me.full_name ? `สวัสดี ${esc(ctx.me.full_name)}` : 'สวัสดี';

  const todo = [
    ...notChecked.map((x) => `<a href="#daily"><span class="dot" style="background:var(--amber)"></span>
      <span>ยังเช็กชื่อห้อง ${esc(roomName(x.c))} ไม่ครบ (${x.todayRows.length}/${x.roster.length} คน)</span></a>`),
    ...(ctx.menus.has('meals') && !holidayToday ? cards.filter((x) => x.roster.length && x.mealMarked < x.roster.length).map((x) => `<a href="#meals"><span class="dot" style="background:var(--amber)"></span>
      <span>ยังเช็กอาหารกลางวันห้อง ${esc(roomName(x.c))} ไม่ครบ (${x.mealMarked}/${x.roster.length} คน)</span></a>`) : []),
    ...(pendingRem ? [`<a href="#remedial"><span class="dot" style="background:var(--amber)"></span><span>ติดตาม 0 ร มส: มี ${pendingRem} รายการรอยืนยัน</span></a>`] : []),
    ...(riskAll.length ? [`<a href="#reports"><span class="dot" style="background:var(--red)"></span>
      <span>นักเรียน ${riskAll.length} คน มาเรียนต่ำกว่าร้อยละ 80 ในภาคนี้</span></a>`] : []),
  ];

  const todoHtml = (todo.length ? todo : [`<a href="#daily"><span class="dot" style="background:var(--green)"></span><span>เช็กชื่อวันนี้ครบทุกห้องแล้ว</span></a>`])
    .map((h, i) => h.replace('<a ', `<a class="fx-in" style="--i:${i}" `)).join('');
  const initial = esc(((ctx.me.full_name || '').replace(/^(ครู|นาย|นางสาว|นาง)\s*/, '').replace(/^[เแโใไ]/, '')[0]) || '?');
  const can = (v) => ctx.menus.has(v);
  const APPS = MENU_ORDER.filter((v) => v !== 'home' && can(v)).map((v) => [v, plain(v)]);

  el.innerHTML = `
    <section class="welcome fx-dots">
      <div class="av" aria-hidden="true">${initial}</div>
      <div><h1>${greet}</h1>
        <p>${['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'][d.getDay()]}ที่ ${esc(thaiDate(today))} · ภาคเรียนที่ ${ctx.term.term} ปีการศึกษา ${ctx.term.academic_year}</p></div>
      ${rooms.length && can('daily') ? '<a class="btn" href="#daily">เช็กชื่อวันนี้</a>' : ''}
    </section>
    ${todayDay ? `<div class="day-note ${todayDay.kind}" role="status" style="margin-bottom:12px"><b>วันนี้ ${KIND_SHORT[todayDay.kind] ?? ''}</b> · ${esc(todayDay.name)}${holidayToday ? ' — ไม่ต้องเช็กชื่อ' : ''}</div>` : ''}
    ${hasNoDuties(ctx) ? '<div class="notice">คุณยังไม่ได้รับมอบหมายเป็นครูประจำชั้นหรือครูผู้สอน — กรุณาแจ้งผู้ดูแลระบบให้กำหนดห้องและวิชา หรือเปิดเมนูที่ต้องการให้</div>' : ''}
    <div class="card fx-fade" style="--i:0"><div class="card-title">${icon('home')}เมนูลัด</div>
      <nav class="apps">${APPS.map(([v, label]) => `<a href="#${v}" data-v="${v}"><span class="tile">${icon(v)}</span><span>${label}</span></a>`).join('')}</nav></div>
    ${(rooms.length && can('daily')) || pendingRem ? `<div class="todo">${todoHtml}</div>` : ''}

    ${rooms.length ? `<h2>ห้องที่ดูแล</h2>
    <div class="grid">${cards.map(({ c, roster, todayRows, series, risk, absent, meal, mealMarked }, i) => `
      <div class="card room-card fx-fade" style="--i:${i + 1}">
        <div class="top">
          <div class="room-id">${ringHtml(todayRows.length && roster.length ? Math.round(100 * (roster.length - absent) / roster.length) : null)}<div><div class="roomno">${esc(roomName(c))}</div><div class="small muted">${esc(levelName(c.level))} · ${roster.length} คน</div></div></div>
          ${!roster.length ? '<span class="chip">ยังไม่มีนักเรียน</span>'
            : todayRows.length >= roster.length ? '<span class="chip chip-ok">เช็กชื่อแล้ว</span>'
            : todayRows.length ? `<span class="chip chip-warn">เช็กแล้ว ${todayRows.length}/${roster.length}</span>`
            : '<span class="chip chip-bad">ยังไม่เช็กชื่อ</span>'}
        </div>
        ${series.length ? `<div class="spark" title="ร้อยละการมาเรียน 10 วันเรียนล่าสุด">
          <div class="bars">${series.map((x) => `<i class="${x.d === today ? 'today' : x.pct < 80 ? 'low' : ''}" style="height:${Math.max(4, x.pct)}%" title="${esc(thaiDate(x.d, true))}: ${x.pct}%"></i>`).join('')}</div>
          <div class="axis"><span>${esc(THAI_DOW[fromIso(series[0].d).getDay()])} ${fromIso(series[0].d).getDate()}</span><span>มาเรียน 10 วันเรียนล่าสุด</span><span>${esc(THAI_DOW[fromIso(series.at(-1).d).getDay()])} ${fromIso(series.at(-1).d).getDate()}</span></div></div>` : '<p class="small muted" style="margin:0">ยังไม่มีข้อมูลเวลาเรียน</p>'}
        <div class="stats">
          <div class="stat"><b${todayRows.length ? ` data-tick="${roster.length - absent}"` : ''}>${todayRows.length ? roster.length - absent : '–'}</b><span>มาวันนี้</span></div>
          <div class="stat"><b style="${absent ? 'color:var(--red)' : ''}"${todayRows.length ? ` data-tick="${absent}"` : ''}>${todayRows.length ? absent : '–'}</b><span>ขาดวันนี้</span></div>
          ${can('meals') ? `<div class="stat"><b${mealMarked ? ` data-tick="${meal}"` : ''}>${mealMarked ? meal : '–'}</b><span>ทานอาหารวันนี้</span></div>` : ''}
          <div class="stat"><b style="${risk.length ? 'color:var(--red)' : ''}" data-tick="${risk.length}">${risk.length}</b><span>ต่ำกว่า 80%</span></div>
        </div>
        ${risk.length ? `<div class="small">${risk.slice(0, 3).map((r) => `<div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(fullName(r.st))}</span><span class="chip chip-bad">${r.pct}%</span></div>`).join('')}${risk.length > 3 ? `<div class="muted">และอีก ${risk.length - 3} คน</div>` : ''}</div>` : ''}
        <div class="row">${can('students') ? `<a class="btn btn-sm" href="#students">${icon('students')}รายชื่อ</a>` : ''}${can('reports') ? `<a class="btn btn-sm" href="#reports">${icon('reports')}รายงาน</a>` : ''}</div>
      </div>`).join('')}</div>` : ''}

    ${can('period') || can('scores') ? '<h2>วิชาที่สอน</h2>' : ''}
    ${!(can('period') || can('scores')) ? '' : ctx.myCourses.length ? `<div class="tbl-wrap"><table class="tbl tbl-card"><thead><tr><th>รายวิชา</th><th>ห้อง</th><th class="hide-sm">ครูผู้สอน</th><th></th></tr></thead><tbody>
      ${ctx.myCourses.map((k) => `<tr><td class="tc-ttl"><b>${esc(k.subject?.code)}</b> ${esc(k.subject?.name)}</td><td data-l="ห้อง">${esc(roomName(k.classroom))}</td>
        <td class="small muted hide-sm">${esc(k.teachers.map((t) => t.full_name).join(', '))}</td>
        <td class="n tc-act" style="white-space:nowrap">${can('period') ? `<a class="btn btn-sm" href="#period" data-k="${esc(k.id)}" data-v="period">${icon('period')}เช็กชื่อ</a>` : ''}
          ${can('scores') ? `<a class="btn btn-sm" href="#scores" data-k="${esc(k.id)}" data-v="scores">${icon('scores')}คะแนน</a>` : ''}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">ยังไม่มีวิชาที่ได้รับมอบหมายในภาคเรียนนี้</div>'}`;
  el.querySelectorAll('[data-k]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); ctx.go(a.dataset.v, { course: a.dataset.k }); }));
  tick(el); rings(el);
  return ripple(el);
}

// วงกลมร้อยละมาเรียนวันนี้ (null = ยังไม่เช็กชื่อ)
function ringHtml(p) {
  return `<div class="fx-ring${p !== null && p < 80 ? ' low' : ''}"${p !== null ? ` data-p="${p}"` : ''} role="img" aria-label="${p !== null ? `มาเรียนวันนี้ร้อยละ ${p}` : 'ยังไม่เช็กชื่อวันนี้'}">
    <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" pathLength="100"/><circle class="v" cx="22" cy="22" r="18" pathLength="100"/></svg>
    <b>${p !== null ? `${p}%` : '–'}</b></div>`;
}
