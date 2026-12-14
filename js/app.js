import { db } from './db.js?v=2569.11.1-62';
import { esc, $, $$, toast, indexBy, roomName, thaiDate, iso } from './util.js?v=2569.11.1-62';
import { icon } from './icons.js?v=2569.11.1-62';
import { prefetchOffline } from './prefetch.js?v=2569.11.1-62';
import { initPwa } from './pwa.js?v=2569.11.1-62';
import { initDateFields } from './datefield.js?v=2569.11.1-62';
import { trackWrites, saveState } from './savestate.js?v=2569.11.1-62';
import { BRAND, VERSION } from './brand.js?v=2569.11.1-62';
import { mountNav, labelHtml } from './navbar.js?v=2569.11.1-62';
import { computeAlerts, computeBadges, badge, showAlerts } from './notify.js?v=2569.11.1-62';
import { openSearch, initSearchKey } from './search.js?v=2569.11.1-62';
import { openPrefs } from './prefs.js?v=2569.11.1-62';
import { changeOwnPassword, finishRecovery, forgotPassword } from './password.js?v=2569.11.1-62';
import { editName, needsThaiName } from './profile-name.js?v=2569.11.1-62';
import * as home from './views/home.js?v=2569.11.1-62';
import * as students from './views/students.js?v=2569.11.1-62';
import * as daily from './views/daily.js?v=2569.11.1-62';
import * as backdate from './views/backdate.js?v=2569.11.1-62';
import * as period from './views/period.js?v=2569.11.1-62';
import * as reports from './views/reports.js?v=2569.11.1-62';
import * as setup from './views/setup.js?v=2569.11.1-62';
import * as scores from './views/scores.js?v=2569.11.1-62';
import * as meals from './views/meals.js?v=2569.11.1-62';
import * as health from './views/health.js?v=2569.11.1-62';
import * as traits from './views/traits.js?v=2569.11.1-62';
import * as remedial from './views/remedial.js?v=2569.11.1-62';
import { renderStudentCheck } from './views/student-check.js?v=2569.11.1-62';
import { NAV, MENU_GROUPS, ROLE_GROUP, MENU_ORDER, allowedMenus } from './menus.js?v=2569.11.1-62';
import * as print from './views/print.js?v=2569.11.1-62';
import { renderAcademic, renderDirector } from './views/review.js?v=2569.11.1-62';

const VIEWS = { home, students, daily, backdate, meals, period, reports, setup, scores, health, traits, remedial, print,
  review: { render: renderAcademic }, approve: { render: renderDirector } };
const root = document.getElementById('app');
let cleanup = null;
let navCtl = null;

// ---------------------------------------------------------------------
// ข้อมูลกลางที่ทุกหน้าจอใช้ร่วมกัน
// ---------------------------------------------------------------------
async function loadContext(userId) {
  const [profiles, settingsRows, terms, ppRoles] = await Promise.all([
    db.select('profiles', { order: ['full_name'] }),
    db.select('school_settings'),
    db.select('terms', { order: ['academic_year', 'desc'] }),
    db.select('pp_roles').catch(() => []),                        // หน้าที่วิชาการ/ผอ. (ยังไม่ได้รัน pp_roles.sql = ไม่มีใครมีหน้าที่)
  ]);
  const me = profiles.find((p) => p.id === userId) || { id: userId, role: 'pending', full_name: '' };
  const active = me.role === 'teacher' || me.role === 'admin';
  const ctx = { db, me, isAdmin: me.role === 'admin', profiles, profileById: indexBy(profiles),
    settings: settingsRows[0] || {}, terms, ppRoles,
    isAcademic: active && ppRoles.some((r) => r.user_id === me.id && r.role === 'academic'),
    isDirector: active && ppRoles.some((r) => r.user_id === me.id && r.role === 'director') };
  if (me.role === 'pending') return ctx;

  ctx.term = terms.find((t) => t.is_current) || terms[0] || null;
  const year = ctx.term?.academic_year;
  const [classrooms, ct, subjects, courses, cteach] = await Promise.all([
    year ? db.select('classrooms', { eq: { academic_year: year } }) : [],
    db.select('classroom_teachers'),
    db.select('subjects', { order: ['code'] }),
    ctx.term ? db.select('courses', { eq: { term_id: ctx.term.id } }) : [],
    db.select('course_teachers'),
  ]);
  const order = (c) => ['อ', 'ป', 'ม'].indexOf(c.level[0]) * 100 + Number(c.level.split('.')[1]) * 10 + c.room;
  ctx.classrooms = classrooms.sort((a, b) => order(a) - order(b));
  ctx.classroomById = indexBy(ctx.classrooms);
  ctx.homeroomTeachers = (cid) => ct.filter((x) => x.classroom_id === cid).map((x) => ctx.profileById[x.teacher_id]).filter(Boolean);
  ctx.classroomTeacherRows = ct;
  ctx.myClassrooms = ctx.isAdmin ? ctx.classrooms
    : ctx.classrooms.filter((c) => ct.some((x) => x.classroom_id === c.id && x.teacher_id === me.id));
  ctx.subjects = subjects; ctx.subjectById = indexBy(subjects);
  ctx.courseTeacherRows = cteach;
  ctx.courses = courses.filter((k) => ctx.classroomById[k.classroom_id])
    .map((k) => ({ ...k, subject: ctx.subjectById[k.subject_id], classroom: ctx.classroomById[k.classroom_id],
      teachers: cteach.filter((x) => x.course_id === k.id).map((x) => ctx.profileById[x.teacher_id]).filter(Boolean) }))
    .sort((a, b) => order(a.classroom) - order(b.classroom) || a.sort_order - b.sort_order);
  ctx.courseById = indexBy(ctx.courses);
  ctx.myCourses = ctx.isAdmin ? ctx.courses : ctx.courses.filter((k) => k.teachers.some((t) => t.id === me.id));
  ctx.courseLabel = (k) => `${k.subject?.code ?? ''} ${k.subject?.name ?? ''} — ${roomName(k.classroom)}`;
  ctx.menus = allowedMenus(ctx);
  ctx.alerts = await computeAlerts(ctx);
  return ctx;
}

// ---------------------------------------------------------------------
// หน้าเข้าสู่ระบบ
// ---------------------------------------------------------------------
function loginCover(sub) {
  return `<div class="login-cover">
    <a class="login-back" href="../" title="กลับหน้าทางเข้า Wangluek (Y.N.) Connected">← กลับหน้าทางเข้า</a>
    <div class="plate"><img class="logo" src="${BRAND.logo}" alt=""><div><b>${esc(BRAND.name)}</b><span>${esc(BRAND.tagline)}</span></div></div>
    <ul><li>เช็กชื่อรายวันและรายคาบ เห็นพร้อมกันทุกเครื่อง</li><li>กรอกคะแนน ตัดเกรด คิด มส ให้อัตโนมัติ</li>
      <li>น้ำหนัก-ส่วนสูงตามเกณฑ์กรมอนามัย</li><li>พิมพ์ ปพ.6 ทั้งห้องในครั้งเดียว</li></ul>
    <small style="opacity:.75">${sub}</small>
    <small style="opacity:.6">เวอร์ชัน ${VERSION}</small></div>`;
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-student]'); if (!a) return;
  e.preventDefault(); location.hash = 'student'; boot();
});

function renderLogin() {
  if (db.mode === 'demo') {
    const users = db.auth.demoUsers().filter((u) => u.has_account !== false);
    const roleText = { admin: 'ผู้ดูแลระบบ', teacher: 'ครู', pending: 'รออนุมัติ' };
    root.innerHTML = `
      <div class="login"><div class="login-book">${loginCover('โหมดทดลอง · ข้อมูลตัวอย่าง ชื่อสมมติ')}
        <div class="login-form">
          <h1>เข้าใช้งาน</h1>
          <p class="muted small" style="margin:0">เลือกบทบาทที่ต้องการทดลอง แล้วลองเปิดอีกแท็บเป็นอีกคน เพื่อดูข้อมูลอัปเดตพร้อมกัน</p>
          <div class="who-pick">
            ${users.map((u) => `<button class="btn" data-u="${esc(u.id)}"><span>${esc(u.full_name)}</span>
              <span class="chip ${u.role === 'admin' ? 'chip-info' : u.role === 'pending' ? 'chip-warn' : ''}">${esc(roleText[u.role])}</span></button>`).join('')}
          </div>
          <a href="#student" class="btn btn-ghost" data-student style="justify-content:center">นักเรียน: ตรวจสอบผลการเรียน</a>
        </div></div></div>`;
    $$('[data-u]', root).forEach((b) => b.addEventListener('click', async () => { await db.auth.signIn(b.dataset.u); boot(); }));
    return;
  }
  let mode = 'in';
  const draw = () => {
    root.innerHTML = `
      <div class="login"><div class="login-book">${loginCover('ข้อมูลทุกห้องอยู่ในฐานข้อมูลกลางของโรงเรียน')}
        <div class="login-form">
          <h1>${mode === 'in' ? 'เข้าสู่ระบบ' : 'สมัครใช้งาน'}</h1>
          <div class="tabs"><button data-m="in" class="${mode === 'in' ? 'on' : ''}">เข้าสู่ระบบ</button>
            <button data-m="up" class="${mode === 'up' ? 'on' : ''}">สมัครใช้งาน (ครู)</button></div>
          <form id="f-login">
            ${mode === 'up' ? '<label>ชื่อ-นามสกุล (ภาษาไทย ใช้พิมพ์ในเอกสาร)<input type="text" id="l-name" name="name" required placeholder="เช่น นายวรากร ตรงต่อกิจ"></label>' : ''}
            <label>อีเมล<input type="email" id="l-email" name="email" autocomplete="username" required></label>
            <label>รหัสผ่าน<input type="password" id="l-pass" name="password" minlength="6" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}" required></label>
            <button class="btn btn-primary" type="submit" style="justify-content:center;padding-block:10px">${mode === 'in' ? 'เข้าสู่ระบบ' : 'สมัครใช้งาน'}</button>
            ${mode === 'in' ? '<button type="button" class="btn btn-ghost btn-sm" id="l-forgot" style="justify-content:center">ลืมรหัสผ่าน?</button>' : ''}
            ${mode === 'up' ? '<p class="muted small" style="margin:0">สมัครแล้วต้องรอผู้ดูแลระบบอนุมัติก่อนจึงจะเห็นข้อมูล ผู้สมัครคนแรกของระบบจะเป็นผู้ดูแลระบบอัตโนมัติ</p>' : ''}
          </form>
          <a href="#student" class="btn btn-ghost" data-student style="justify-content:center">นักเรียน: ตรวจสอบผลการเรียน</a>
        </div></div></div>`;
    $$('[data-m]', root).forEach((b) => b.addEventListener('click', () => { mode = b.dataset.m; draw(); }));
    $('#l-forgot')?.addEventListener('click', () => forgotPassword(db, $('#l-email').value));
    $('#f-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target).entries());
      try {
        if (mode === 'in') { await db.auth.signIn(f.email, f.password); boot(); }
        else {
          const r = await db.auth.signUp(f.email, f.password, f.name);
          if (r.session) boot();
          else { toast('สมัครแล้ว กรุณายืนยันอีเมลจากกล่องจดหมาย แล้วกลับมาเข้าสู่ระบบ'); mode = 'in'; draw(); }
        }
      } catch (err) { toast(err.message, 'err'); }
    });
  };
  draw();
}

// ---------------------------------------------------------------------
// โครงหน้าหลัก (ปกสมุด + หน้ากระดาษ)
// ---------------------------------------------------------------------
const schoolLine = (ctx) => (ctx.settings.school_name ? `โรงเรียน${ctx.settings.school_name}` : 'ยังไม่ได้ตั้งชื่อโรงเรียน');
const termLine = (ctx) => (ctx.term ? `ภาคเรียนที่ ${ctx.term.term} ปีการศึกษา ${ctx.term.academic_year}` : 'ยังไม่ได้ตั้งภาคเรียน');

let clockTimer = null;
const THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
function tickClock() {
  const d = new Date(); const dt = $('#tb-date span'); const tm = $('#tb-time span');
  if (!dt || !tm) { clearInterval(clockTimer); clockTimer = null; return; }
  dt.textContent = `วัน${THAI_DAYS[d.getDay()]}ที่ ${thaiDate(iso(d))}`;
  tm.textContent = `${d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} น.`;
}
function showNet() {
  const el = $('#tb-net'); if (!el) return;
  const s = saveState(); const online = navigator.onLine;
  const [text, cls] = !online ? [s.queued ? `ออฟไลน์ · รอส่ง ${s.queued}` : 'ออฟไลน์', 'off'] : s.failed ? ['บันทึกไม่สำเร็จ', 'off']
    : s.queued ? [`รอส่ง ${s.queued} รายการ`, 'busy'] : s.pending ? ['กำลังบันทึก…', 'busy'] : s.justSaved ? ['บันทึกแล้ว', ''] : ['ออนไลน์', 'quiet'];
  el.classList.toggle('off', cls === 'off'); el.classList.toggle('busy', cls === 'busy'); el.classList.toggle('quiet', cls === 'quiet'); el.textContent = text;
}
window.addEventListener('wl-save', showNet);
window.addEventListener('wl-synced', (e) => {
  const { sent, over, failed } = e.detail;
  if (sent) toast(`ส่งข้อมูลที่ค้างไว้แล้ว ${sent} รายการ${over ? ` · ทับข้อมูลที่ผู้อื่นแก้ระหว่างออฟไลน์ ${over} ช่อง (ใช้ค่าที่คุณบันทึก)` : ''}`);
  if (failed.length) toast(`บางรายการส่งไม่สำเร็จ ${failed.length} รายการ: ${failed[0]}`, 'err');
});
window.addEventListener('wl-auth', () => toast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่ ข้อมูลที่ค้างไว้จะถูกส่งหลังเข้าสู่ระบบ', 'err'));
window.addEventListener('online', () => { toast('กลับมาออนไลน์แล้ว'); });
window.addEventListener('offline', () => { toast('ไม่มีสัญญาณอินเทอร์เน็ต — เช็กชื่อและเช็กอาหารยังบันทึกได้ จะส่งให้อัตโนมัติเมื่อมีสัญญาณ', 'err'); });
async function logout() {
  try { await db.auth.signOut(); } catch (err) { toast(err.message, 'err'); return; }
  boot();
}
window.addEventListener('online', showNet);
window.addEventListener('offline', showNet);

function renderShell(ctx) {
  const item = (v) => `<a href="#${v}" data-v="${v}">${icon(v)}<span>${labelHtml(NAV[v])}</span></a>`;
  const name = ctx.me.full_name || ctx.me.email || '';
  root.innerHTML = `
    <div class="shell">
      <aside class="side no-print">
        <div class="brand"><img class="mark" src="${BRAND.logo}" alt=""><b>${esc(BRAND.name)}</b>
          <small id="brand-school">${esc(schoolLine(ctx))}</small>
          <small id="brand-term">${esc(termLine(ctx))}</small>
          <small class="ver" title="ถ้าไม่ใช่เลขล่าสุด ให้กด Ctrl+F5">เวอร์ชัน ${VERSION}</small></div>
        <nav class="nav">
          ${item('home')}
          ${[...MENU_GROUPS, ROLE_GROUP].map((g) => { const vs = g.items.filter((v) => ctx.menus.has(v)); return vs.length ? `<div class="sec">${g.label}</div>${vs.map(item).join('')}` : ''; }).join('')}
          ${ctx.isAdmin ? `<div class="sec">ผู้ดูแลระบบ</div>${item('setup')}` : ''}
          <div class="sec">แอปในเครือ</div>
          ${BRAND.siblings.map((s) => `<a href="${esc(s.url)}" class="ext">${icon('link')}<span>${esc(s.name)}</span></a>`).join('')}
        </nav>
      </aside>
      <main class="main">
        <header class="topbar no-print">
          <div class="tb-title"><b id="tb-title"></b><small id="tb-term">${esc(termLine(ctx))}</small></div>
          <div class="tb-clock"><span id="tb-date">${icon('daily')}<span></span></span><i class="sep"></i><span id="tb-time">${icon('period')}<span></span></span></div>
          <div class="tb-tools">
            <button class="btn btn-sm" id="btn-search" title="ค้นหาด่วน (Ctrl+K)" aria-label="ค้นหาด่วน">${icon('search')}</button>
            <button class="btn btn-sm" id="btn-prefs" title="การแสดงผล (ธีม ขนาดตัวอักษร)" aria-label="การแสดงผล">${icon('prefs')}</button>
          </div>
          <span class="live tb-net" id="tb-net"></span>
          <div class="tb-user"><span class="avatar" aria-hidden="true">${esc((name.replace(/^(ครู|นาย|นางสาว|นาง)\s*/, '').replace(/^[เแโใไ]/, '')[0]) || '?')}</span>
            <span class="nm"><b title="${esc(name)}">${esc(name)}</b><small>${ctx.isAdmin ? 'ผู้ดูแลระบบ' : 'ครู'}</small></span>
            <button class="btn btn-sm" id="btn-name" title="แก้ชื่อของฉัน (ชื่อที่พิมพ์ในเอกสาร)" aria-label="แก้ชื่อของฉัน">${icon('scores')}</button>
            ${db.mode === 'demo' ? '' : `<button class="btn btn-sm" id="btn-pw" title="เปลี่ยนรหัสผ่าน" aria-label="เปลี่ยนรหัสผ่าน">${icon('lock')}</button>`}
            <button class="btn btn-sm" id="logout" title="ออกจากระบบ" aria-label="ออกจากระบบ">${icon('logout')}</button></div>
        </header>
        <div class="main-pad">${db.mode === 'demo' ? `<div class="demo-bar no-print"><span><b>โหมดทดลอง</b> ข้อมูลตัวอย่าง (ชื่อสมมติ) เก็บในเบราว์เซอร์นี้เท่านั้น</span>
        <button class="btn btn-sm" id="demo-reset">ล้างข้อมูลทดลอง</button></div>` : ''}<div class="main-inner" id="view" tabindex="-1"></div></div></main>
    </div>
    <div id="bnav-root"></div>`;
  navCtl = mountNav($('#bnav-root'), { labels: NAV, version: VERSION, ext: BRAND.siblings,
    ok: MENU_ORDER.filter((v) => ctx.menus.has(v)) });
  $('#logout').addEventListener('click', logout);
  $('#btn-pw')?.addEventListener('click', () => changeOwnPassword(db));
  $('#btn-name').addEventListener('click', () => renameMe(ctx));
  $('#btn-search').addEventListener('click', () => openSearch(ctx, { logout }));
  $('#btn-prefs').addEventListener('click', openPrefs);
  $('#demo-reset')?.addEventListener('click', async () => { db.resetDemo(); await db.auth.signOut(); boot(); });
  clearInterval(clockTimer); tickClock(); clockTimer = setInterval(tickClock, 1000);
  showNet();
}

// จุดแดงจำนวนเรื่องที่ตั้งค่ายังไม่ครบ: เมนูด้านข้าง · เมนูลัดหน้าหลัก · แถบล่าง
let curCtx = null;
let work = {};                                  // งานค้างรายเมนู (เช็กชื่อวันนี้ ฯลฯ)
let workAt = 0; let workBusy = false;
function paintBadges() {
  const counts = { ...work, setup: curCtx?.alerts?.length || 0 };
  for (const v of ['setup', 'daily', 'meals', 'remedial']) {
    const n = counts[v] || 0;
    $$(`.nav a[data-v="${v}"], .apps a[data-v="${v}"] .tile`).forEach((el) => {
      el.querySelector(':scope > .nbadge')?.remove();
      if (n) el.insertAdjacentHTML('beforeend', badge(n));
    });
    navCtl?.setBadge(v, n);
  }
}
async function refreshWork(force) {
  if (!curCtx || workBusy || (!force && Date.now() - workAt < 20000)) return;
  workBusy = true;
  try { work = await computeBadges(curCtx); workAt = Date.now(); paintBadges(); } catch { /* ไม่กระทบการใช้งาน */ } finally { workBusy = false; }
}
// แตะเมนูตั้งค่าระบบขณะมีเรื่องค้าง → แสดงรายการก่อน
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-v="setup"]');
  if (!a || !curCtx?.alerts?.length) return;
  e.preventDefault();
  showAlerts(curCtx.alerts, (tab) => {
    curCtx.params = tab ? { tab } : {};
    if (location.hash === '#setup') route(curCtx); else location.hash = 'setup';
  });
}, true);

// โครงร่างหน้าระหว่างรอข้อมูล (แทนแถบโหลด)
const SKELETON = `<div class="skel-page" role="status" aria-label="กำลังโหลด"><i class="skel" style="width:38%;height:28px"></i><i class="skel" style="width:62%;height:14px;margin-top:10px"></i>
  <div class="skel-rows">${'<i class="skel"></i>'.repeat(7)}</div></div>`;

let lastView = null;
async function route(ctx) {
  const v = (location.hash.replace('#', '') || 'home').split('?')[0];
  const view = VIEWS[v] && ctx.menus.has(v) ? v : 'home';
  $$('.nav a[data-v]').forEach((a) => a.classList.toggle('on', a.dataset.v === view));
  navCtl?.setView(view);
  const tt = $('#tb-title'); if (tt) tt.textContent = NAV[view] || '';
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  const el = $('#view');
  el.classList.remove('enter');
  el.innerHTML = SKELETON;
  try { cleanup = (await VIEWS[view].render(el, ctx)) || null; }
  catch (err) { console.error(err); el.innerHTML = `<div class="card"><h2>เปิดหน้านี้ไม่สำเร็จ</h2><p>${esc(err.message)}</p></div>`; }
  void el.offsetWidth; el.classList.add('enter');                // เนื้อหาจางเข้า 150 มิลลิวินาที (ปิดเองเมื่อเครื่องตั้ง "ลดการเคลื่อนไหว")
  paintBadges();
  refreshWork(['daily', 'meals', 'remedial'].includes(lastView));
  lastView = view;
  window.scrollTo(0, 0);
}

// ตารางโครงสร้าง (ภาคเรียน ห้อง วิชา ครู ผู้ใช้ ข้อมูลโรงเรียน) — มีการเปลี่ยนแปลงจากเครื่องใดก็โหลดข้อมูลชุดนี้ใหม่
const STRUCTURE = ['terms', 'classrooms', 'classroom_teachers', 'subjects', 'courses', 'course_teachers', 'profiles', 'school_settings'];
const KEEP = new Set(['refresh', 'go', 'params']);
let hashHandler = null;
let structureOffs = [];

// ให้ ctx เป็นออบเจ็กต์เดียวตลอดการใช้งาน: refresh() เขียนข้อมูลใหม่ทับลงออบเจ็กต์เดิมทุกครั้ง
// (เดิม refresh ครั้งที่ 2 เป็นต้นไปไปเขียนลงสำเนาที่ไม่มีหน้าจอใช้ ข้อมูลที่เพิ่งบันทึกจึงไม่ขึ้นจนกว่าจะรีเฟรช)
function makeLive(ctx, userId) {
  // ทำทีละครั้งตามลำดับ: เรียกหลังบันทึกเสร็จจะได้ข้อมูลที่รวมการบันทึกนั้นแน่นอน
  let chain = Promise.resolve();
  const load = async () => {
    const fresh = await loadContext(userId);
    const menusBefore = [...(ctx.menus || [])].join();
    for (const k of Object.keys(ctx)) if (!KEEP.has(k) && !(k in fresh)) delete ctx[k];
    Object.assign(ctx, fresh);
    const sc = document.getElementById('brand-school'); if (sc) sc.textContent = schoolLine(ctx);
    const tm = document.getElementById('brand-term'); if (tm) tm.textContent = termLine(ctx);
    const tt = document.getElementById('tb-term'); if (tt) tt.textContent = termLine(ctx);
    paintBadges();
    // ผู้ดูแลระบบเปลี่ยนเมนูของเรา → วาดเมนูใหม่ทันที (ถ้ากำลังอยู่หน้าที่ถูกซ่อนจะกลับหน้าแรก)
    if (menusBefore !== [...ctx.menus].join()) { renderShell(ctx); route(ctx); }
  };
  ctx.refresh = () => { const p = chain.then(load, load); chain = p.catch(() => {}); return p; };
  ctx.go = (view, params = {}) => { ctx.params = params; location.hash = view; };
  return ctx;
}

function watchStructure(ctx) {
  structureOffs.forEach((f) => { try { f(); } catch { /* */ } });
  let t = null;
  const later = () => { clearTimeout(t); t = setTimeout(() => ctx.refresh().catch(() => {}), 400); };
  structureOffs = STRUCTURE.map((table) => db.subscribe(table, null, later));
}

// แก้ชื่อตัวเอง → โหลดข้อมูลใหม่ แล้ววาดแถบบน/หน้าปัจจุบันใหม่ (ช่องลงชื่อในรายงานใช้ชื่อใหม่ทันที)
async function renameMe(ctx, note = '') {
  if (!await editName(db, ctx.me, { self: true, note })) return;
  toast('บันทึกชื่อแล้ว');
  await ctx.refresh().catch(() => {});
  renderShell(ctx); route(ctx);
}

async function boot() {
  if (hashHandler) window.removeEventListener('hashchange', hashHandler);
  structureOffs.forEach((f) => { try { f(); } catch { /* */ } }); structureOffs = [];
  const s = await db.auth.session();
  const rec = db.auth.takeRecovery();
  if (rec.error) toast(`ลิงก์ตั้งรหัสผ่านใช้ไม่ได้ (${rec.error}) กรุณากด "ลืมรหัสผ่าน?" เพื่อขอลิงก์ใหม่`, 'err');
  if (/access_token|error_description/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  if (s && rec.recovery) await finishRecovery(db);
  if (!s && location.hash === '#student') return renderStudentCheck(root, db, () => { location.hash = ''; boot(); });
  if (!s) return renderLogin();
  let ctx;
  try { ctx = await loadContext(s.user.id); }
  catch (err) { root.innerHTML = `<div class="login"><div class="card" style="max-width:460px"><h2>เชื่อมต่อฐานข้อมูลไม่สำเร็จ</h2><p>${esc(err.message)}</p></div></div>`; return; }
  if (ctx.me.role === 'pending') {
    root.innerHTML = `<div class="login"><div class="card" style="max-width:460px"><h1>รอการอนุมัติ</h1>
      <p>บัญชี ${esc(ctx.me.email || ctx.me.full_name)} สมัครเรียบร้อยแล้ว กรุณาแจ้งผู้ดูแลระบบให้อนุมัติในหน้า "ตั้งค่าระบบ &gt; ผู้ใช้"</p>
      <button class="btn" id="logout">ออกจากระบบ</button></div></div>`;
    $('#logout').addEventListener('click', logout);
    return;
  }
  makeLive(ctx, s.user.id);
  curCtx = ctx;
  renderShell(ctx);
  watchStructure(ctx);
  setTimeout(() => prefetchOffline(ctx).catch(() => {}), 4000);       // เตรียมข้อมูลไว้ใช้ตอนเน็ตหลุด
  hashHandler = () => route(ctx);
  window.addEventListener('hashchange', hashHandler);
  route(ctx);
  // สมัครด้วยชื่อภาษาอังกฤษ/ไม่มีชื่อ → ชวนแก้เป็นภาษาไทย (ถามครั้งเดียวต่อการเปิดแอป)
  if (needsThaiName(ctx.me) && !sessionStorage.getItem('wl-name-asked')) {
    sessionStorage.setItem('wl-name-asked', '1');
    setTimeout(() => renameMe(ctx, 'ชื่อของคุณยังเป็นภาษาอังกฤษ (หรือว่าง) เอกสารที่พิมพ์ เช่น ช่องลงชื่อครูประจำชั้น จะขึ้นตามชื่อนี้ กรุณาแก้เป็นภาษาไทย'), 800);
  }
}

db.auth.onChange(() => {});
document.querySelector('.skip-link')?.addEventListener('click', (e) => { e.preventDefault(); document.getElementById('view')?.focus(); });
trackWrites(db);
initSearchKey(() => curCtx, logout);
initPwa();
initDateFields();
boot();
