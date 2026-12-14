// ตรวจผลการเรียน (วิชาการ) และ อนุมัติผลการเรียน (ผอ.)
//   รายวิชาของภาคเรียนปัจจุบัน แยกตามห้อง · สถานะ · จำนวน * 0 ร มส · กดดูคะแนน (อ่านอย่างเดียว)
//   เลือกหลายวิชาแล้วผ่าน/ส่งกลับ/อนุมัติพร้อมกัน · ฐานข้อมูลตรวจสิทธิ์และสถานะซ้ำทุกครั้ง
import { esc, $, toast, modal, confirmBox, roomName, fullName } from '../util.js?v=2569.11.1-64';
import { courseRoster } from '../data.js?v=2569.11.1-64';
import { loadCourse, computeCourse } from '../grading.js?v=2569.11.1-64';
import { STATUS_LABEL, STATUS_CHIP, statusOf } from '../course-status.js?v=2569.11.1-64';
import { summarize, snapshotOf, isWaiting, ACTIONS, splitByAction } from '../review-core.js?v=2569.11.1-64';
import { roomSection } from './review-rooms.js?v=2569.11.1-64';

const pref = { academic: 'wait', director: 'wait' };
const TITLE = { academic: 'ตรวจผลการเรียน', director: 'อนุมัติผลการเรียน' };
const HINT = {
  academic: 'ดูผลทุกวิชาของภาคเรียนนี้ เลือกวิชาที่ส่งแล้วกด "ผ่าน" เพื่อส่งต่อให้ ผอ. หรือ "ส่งกลับ" พร้อมเหตุผลให้ครูแก้ · อนุมัติแทน ผอ. ได้เมื่อวิชาตรวจผ่านแล้ว · คำขอแก้หลังอนุมัติ: ไม่รับพร้อมเหตุผล หรืออนุญาตแทน ผอ. เมื่อ ผอ. ลงนามแล้ว',
  director: 'วิชาที่วิชาการตรวจผ่านแล้วรอ ผอ. อนุมัติ · อนุมัติทีละห้อง หรือเลือกบางวิชาแล้วส่งกลับพร้อมเหตุผล · คำขอแก้หลังอนุมัติ: อนุญาตให้แก้ หรือไม่อนุญาตพร้อมเหตุผล',
};

// คำนวณผลของวิชา (ใช้ซ้ำตอนนับและตอนเก็บผลตอนอนุมัติ)
const cache = new Map();
async function computeOf(ctx, course) {
  if (!cache.has(course.id)) {
    cache.set(course.id, (async () => {
      const [roster, data] = await Promise.all([courseRoster(ctx, course), loadCourse(ctx.db, course)]);
      return computeCourse(course, data, roster, ctx.settings.score_rounding || 'floor');
    })().catch((e) => { cache.delete(course.id); throw e; }));
  }
  return cache.get(course.id);
}

// โหลดทีละไม่กี่วิชา เพื่อไม่ให้ยิงฐานข้อมูลพร้อมกันหลายร้อยครั้ง
async function eachLimit(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); }));
}

export const renderAcademic = (el, ctx) => render(el, ctx, 'academic');
export const renderDirector = (el, ctx) => render(el, ctx, 'director');

async function render(el, ctx, mode) {
  cache.clear();
  const again = () => render(el, ctx, mode);
  el.innerHTML = `<div class="page-head"><div><h1>${TITLE[mode]}</h1><p>${esc(HINT[mode])}</p></div></div><p class="muted">กำลังโหลด…</p>`;
  let rows;
  try { rows = await ctx.db.select('pp_course_status'); }
  catch { el.querySelector('p.muted').outerHTML = '<div class="empty">ยังเปิดหน้านี้ไม่ได้ (ผู้ดูแลระบบต้องรัน supabase/pp_course_status.sql ก่อน)</div>'; return; }
  const statusById = Object.fromEntries(rows.map((r) => [r.course_id, r]));
  // คำขอแก้ล่าสุดของแต่ละวิชาที่รอพิจารณา (เหตุผล และนักเรียนที่ขอแก้)
  const reqOf = {};
  if (rows.some((r) => r.status === 'edit_requested')) {
    const evs = await ctx.db.select('pp_approval_events', { eq: { action: 'request_edit' }, order: ['id', 'desc'] }).catch(() => []);
    for (const e of evs) if (statusById[e.course_id]?.status === 'edit_requested' && !reqOf[e.course_id]) reqOf[e.course_id] = e;
  }
  const courses = ctx.courses;
  const waiting = courses.filter((k) => isWaiting(mode, statusById[k.id]));
  const counts = {};
  for (const k of courses) { const st = statusOf(statusById[k.id]); counts[st] = (counts[st] || 0) + 1; }
  const filters = [['wait', `รอ${mode === 'academic' ? 'ตรวจ' : 'อนุมัติ'} (${waiting.length})`], ['all', `ทุกวิชา (${courses.length})`],
    ...Object.keys(STATUS_LABEL).filter((s) => counts[s]).map((s) => [s, `${STATUS_LABEL[s]} (${counts[s]})`])];
  if (!filters.some(([v]) => v === pref[mode])) pref[mode] = 'wait';
  const f = pref[mode];
  const shown = f === 'wait' ? waiting : f === 'all' ? courses : courses.filter((k) => statusOf(statusById[k.id]) === f);
  const rooms = [];
  for (const k of shown) { const r = rooms.find((x) => x.room.id === k.classroom_id); if (r) r.list.push(k); else rooms.push({ room: k.classroom, list: [k] }); }
  const who = { academic: !!ctx.isAcademic, director: !!ctx.isDirector, admin: false, teaches: false };
  const acts = ACTIONS[mode];
  const teacherNames = (k) => k.teachers.map((t) => t.full_name).join(', ') || '—';

  el.innerHTML = `
    <div class="page-head"><div><h1>${TITLE[mode]}</h1><p>${esc(HINT[mode])} · ภาคเรียนที่ ${ctx.term?.term ?? ''}/${ctx.term?.academic_year ?? ''}</p></div>
      <div class="row"><label class="field">แสดง<select id="rv-f">${filters.map(([v, l]) => `<option value="${v}" ${v === f ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div></div>
    ${shown.length ? `<div class="card row" id="rv-bar" style="position:sticky;top:64px;z-index:3;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px">
      <span id="rv-n" class="small muted">ยังไม่ได้เลือกวิชา</span>
      <span class="row" style="gap:6px">${acts.map((a, i) => `<button class="btn btn-sm ${a.style}" data-act="${i}" disabled>${esc(a.label)}</button>`).join('')}</span></div>` : ''}
    ${rooms.map(({ room, list }) => `<div class="card" style="margin-bottom:12px">
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px">
        <label class="row" style="gap:8px;align-items:center"><input type="checkbox" data-room="${room.id}" aria-label="เลือกทั้งห้อง"><h2 style="margin:0">ห้อง ${esc(roomName(room))}</h2></label>
        <span class="row" style="gap:6px;align-items:center"><span class="small muted" data-roomsum="${room.id}"></span>
          ${mode === 'director' ? `<button class="btn btn-sm btn-primary" data-approveroom="${room.id}">อนุมัติทั้งห้อง</button>` : ''}</span></div>
      <div class="tbl-wrap"><table class="tbl tbl-card has-chk"><thead><tr><th style="width:34px"></th><th>วิชา</th><th>ครูผู้สอน</th><th>สถานะ</th>
        <th class="n" title="คะแนนยังไม่ครบ">*</th><th class="n">0</th><th class="n">ร</th><th class="n">มส</th><th></th></tr></thead><tbody>
        ${list.map((k) => { const st = statusOf(statusById[k.id]); const back = ['draft', 'reopened'].includes(st) && statusById[k.id]?.last_reason;
          return `<tr data-row="${k.id}"><td class="tc-chk" data-l="เลือก"><input type="checkbox" data-sel="${k.id}" data-of="${room.id}" aria-label="เลือก ${esc(ctx.courseLabel(k))}"></td>
          <td class="tc-ttl"><b>${esc(k.subject?.code ?? '')}</b> ${esc(k.subject?.name ?? '')}</td>
          <td data-l="ครูผู้สอน" class="small">${esc(teacherNames(k))}</td>
          <td data-l="สถานะ"><span class="chip ${STATUS_CHIP[st]}">${esc(STATUS_LABEL[st])}</span>${back ? `<div class="small muted">ส่งกลับแล้ว: ${esc(back)}</div>` : ''}
            ${st === 'edit_requested' ? `<div class="small">ขอแก้โดย ${esc(ctx.profileById[reqOf[k.id]?.actor]?.full_name || 'ครูผู้สอน')}: ${esc(statusById[k.id]?.last_reason ?? '')}</div>
              <div class="small muted" data-req="${k.id}">นักเรียน: ${reqOf[k.id]?.students?.length ? `${reqOf[k.id].students.length} คน` : 'ทั้งวิชา'}</div>` : ''}</td>
          ${['star', 'zero', 'r', 'ms'].map((c) => `<td class="n" data-l="${{ star: '*', zero: '0', r: 'ร', ms: 'มส' }[c]}" data-c="${c}">…</td>`).join('')}
          <td class="n"><button class="btn btn-sm btn-ghost" data-open="${k.id}">ดูคะแนน</button></td></tr>`; }).join('')}
      </tbody></table></div></div>`).join('') || `<div class="empty">${f === 'wait' ? `ตอนนี้ไม่มีวิชาที่รอ${mode === 'academic' ? 'ตรวจ' : 'อนุมัติ'}` : 'ไม่มีวิชาในกลุ่มนี้'}</div>`}
    <div id="rv-rooms" style="margin-top:12px"></div>`;

  $('#rv-f', el).addEventListener('change', (e) => { pref[mode] = e.target.value; again(); });
  el.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => ctx.go('scores', { course: b.dataset.open, tab: 'scores' })));

  // เลือกแถว / เลือกทั้งห้อง แล้วเปิดปุ่มที่กดได้
  const boxes = () => [...el.querySelectorAll('[data-sel]')];
  const picked = () => boxes().filter((c) => c.checked).map((c) => c.dataset.sel);
  const sync = () => {
    const ids = picked();
    $('#rv-n', el) && ($('#rv-n', el).textContent = ids.length ? `เลือก ${ids.length} วิชา` : 'ยังไม่ได้เลือกวิชา');
    el.querySelectorAll('[data-act]').forEach((b) => { const a = acts[b.dataset.act]; const n = splitByAction(a, ids, statusById, who).ok.length;
      b.disabled = !n; b.textContent = n ? `${a.label} (${n})` : a.label; });
    el.querySelectorAll('[data-room]').forEach((r) => { const mine = boxes().filter((c) => c.dataset.of === r.dataset.room); const n = mine.filter((c) => c.checked).length;
      r.checked = n > 0 && n === mine.length; r.indeterminate = n > 0 && n < mine.length; });
  };
  boxes().forEach((c) => c.addEventListener('change', sync));
  el.querySelectorAll('[data-room]').forEach((r) => r.addEventListener('change', () => {
    boxes().filter((c) => c.dataset.of === r.dataset.room).forEach((c) => { c.checked = r.checked; }); sync();
  }));

  // ทำขั้นเดียวกันกับหลายวิชา แล้วสรุปว่าสำเร็จ/ไม่สำเร็จกี่วิชา
  const run = async (a, ids) => {
    const { ok, skip } = splitByAction(a, ids, statusById, who);
    if (!ok.length) { toast(skip[0]?.why || 'ไม่มีวิชาที่ทำขั้นนี้ได้', 'err'); return; }
    const label = (id) => ctx.courseLabel(ctx.courseById[id]);
    let reason = '';
    if (a.why) {
      const r = await modal(`${a.label} ${ok.length} วิชา`, `<p class="small">${ok.map((id) => esc(label(id))).join('<br>')}</p>
        <label class="field">${esc(a.why)}<textarea name="reason" rows="3" required></textarea></label>`, { okText: a.label });
      if (!r) return;
      reason = String(r.reason || '').trim();
      if (!reason) { toast('ต้องเขียนเหตุผล', 'err'); return; }
    } else if (a.key === 'allow_edit') {
      if (!await confirmBox(`${a.label} ${ok.length} วิชา? วิชาจะกลับไปเป็น "เปิดให้แก้" ครูแก้แล้วต้องส่งผลใหม่ ผ่านวิชาการและ ผอ. อีกครั้ง${skip.length ? ` (ข้าม ${skip.length} วิชาที่ทำขั้นนี้ไม่ได้)` : ''}`, a.label)) return;
    } else {
      const stars = ok.map((id) => [id, cache.has(id) ? null : 0]);
      await Promise.all(ok.map((id) => computeOf(ctx, ctx.courseById[id]).then((c) => { stars.find((x) => x[0] === id)[1] = summarize(c).star; }).catch(() => {})));
      const warn = stars.filter(([, n]) => n > 0);
      const msg = `${a.label} ${ok.length} วิชา?${skip.length ? ` (ข้าม ${skip.length} วิชาที่ทำขั้นนี้ไม่ได้)` : ''}`
        + (warn.length ? ` · มี ${warn.length} วิชาที่คะแนนยังไม่ครบ (*): ${warn.map(([id, n]) => `${label(id)} ${n} คน`).join(', ')}` : '');
      if (!await confirmBox(msg, a.label)) return;
    }
    let done = 0; const fail = [];
    for (const id of ok) {
      try {
        const args = { p_course: id };
        if (a.why) args.p_reason = reason;
        if (a.key === 'allow_edit') args.p_on_behalf = !!a.onBehalf;
        if (a.key === 'approve') { args.p_on_behalf = !!a.onBehalf; args.p_snapshot = snapshotOf(await computeOf(ctx, ctx.courseById[id]).catch(() => ({}))); }
        await ctx.db.rpc(a.rpc, args); done++;
      } catch (err) { fail.push(`${label(id)}: ${err.message}`); }
    }
    if (done) toast(`${a.label}แล้ว ${done} วิชา`);
    if (fail.length) toast(`ไม่สำเร็จ ${fail.length} วิชา · ${fail[0]}`, 'err');
    again();
  };
  el.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => run(acts[b.dataset.act], picked())));
  el.querySelectorAll('[data-approveroom]').forEach((b) => b.addEventListener('click', () => {
    const ids = shown.filter((k) => k.classroom_id === b.dataset.approveroom).map((k) => k.id);
    run(acts.find((a) => a.key === 'approve'), ids);
  }));
  sync();
  roomSection($('#rv-rooms', el), ctx, mode, f, again).catch(() => {});
  if (mode === 'director') el.querySelectorAll('[data-approveroom]').forEach((b) => {
    const n = splitByAction(acts[0], shown.filter((k) => k.classroom_id === b.dataset.approveroom).map((k) => k.id), statusById, who).ok.length;
    b.disabled = !n; b.textContent = n ? `อนุมัติทั้งห้อง (${n})` : 'อนุมัติทั้งห้อง';
  });

  // ชื่อนักเรียนที่ขอแก้
  for (const [cid, e] of Object.entries(reqOf)) {
    if (!e.students?.length) continue;
    courseRoster(ctx, ctx.courseById[cid]).then((roster) => {
      const box = el.querySelector(`[data-req="${cid}"]`); if (!box) return;
      const names = e.students.map((sid) => roster.find((s) => s.id === sid)).map((s) => (s ? `${s.number ?? ''} ${fullName(s)}`.trim() : 'นักเรียนที่ออกจากห้อง'));
      box.textContent = `นักเรียน: ${names.join(', ')}`;
    }).catch(() => {});
  }

  // นับ * 0 ร มส ของแต่ละวิชา และรวมต่อห้อง
  const sum = {};
  await eachLimit(shown, 6, async (k) => {
    const tr = el.querySelector(`tr[data-row="${k.id}"]`); if (!tr) return;
    try {
      const s = summarize(await computeOf(ctx, k));
      for (const c of ['star', 'zero', 'r', 'ms']) { const td = tr.querySelector(`[data-c="${c}"]`); td.textContent = s[c] || '–'; if (s[c]) td.style.fontWeight = '700'; }
      const t = (sum[k.classroom_id] ||= { star: 0, zero: 0, r: 0, ms: 0 });
      for (const c of Object.keys(t)) t[c] += s[c];
      const box = el.querySelector(`[data-roomsum="${k.classroom_id}"]`);
      if (box) box.textContent = `* ${t.star} · 0 ${t.zero} · ร ${t.r} · มส ${t.ms}`;
    } catch { tr.querySelectorAll('[data-c]').forEach((td) => { td.textContent = '?'; td.title = 'โหลดคะแนนไม่ได้'; }); }
  });
}
