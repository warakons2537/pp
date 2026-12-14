// =====================================================================
//  ชั้นข้อมูล: ใช้ Supabase จริง หรือ "โหมดทดลอง" (เก็บในเบราว์เซอร์)
//  หน้าจอทุกหน้าเรียกผ่าน API ชุดเดียวกัน จึงสลับได้โดยไม่ต้องแก้หน้าจอ
// =====================================================================
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=2569.11.1-64';
import { createOffline, idbKv } from './offline.js?v=2569.11.1-64';
import { seedDemo } from './demo-data.js?v=2569.11.1-64';
import { diffRows } from './change-log.js?v=2569.11.1-64';
import { denyReason, applyAction, isLocked, STATUS_LABEL } from './course-status.js?v=2569.11.1-64';
import { roomDenyReason, roomApplyAction, roomDiffRows, roomOfStudent } from './room-status.js?v=2569.11.1-64';

const thaiError = (e) => {
  const m = String(e?.message || e);
  if (/row-level security|permission denied/i.test(m)) return new Error('ไม่มีสิทธิ์บันทึกข้อมูลส่วนนี้');
  if (/duplicate key/i.test(m)) return new Error('ข้อมูลซ้ำกับที่มีอยู่แล้ว');
  if (/Invalid login credentials/i.test(m)) return new Error('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  if (/function public\.admin_set_password/i.test(m)) return new Error('ยังไม่ได้รันไฟล์ supabase/admin_password.sql (หรือ schema.sql ฉบับใหม่) ใน Supabase');
  if (/New password should be different/i.test(m)) return new Error('รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม');
  if (/Password should be at least/i.test(m)) return new Error('รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร');
  if (/rate limit|security purposes/i.test(m)) return new Error('ขอส่งอีเมลถี่เกินไป กรุณารอสักครู่แล้วลองใหม่');
  if (/Email not confirmed/i.test(m)) return new Error('ยังไม่ได้ยืนยันอีเมล กรุณาเปิดลิงก์ในอีเมลก่อน');
  if (/Invalid path specified/i.test(m)) return new Error(`ที่อยู่ฐานข้อมูลไม่ถูกต้อง (แอปกำลังใช้ ${String(SUPABASE_URL).trim() || '(ว่าง)'}) ต้องเป็น https://xxxx.supabase.co เท่านั้น ถ้าแก้ config.js แล้ว ให้รอ 10 นาทีแล้วกด Ctrl+F5`);
  return e instanceof Error ? e : new Error(m);
};

// ---------------------------------------------------------------------
//  Supabase
// ---------------------------------------------------------------------
function supabaseDb() {
  if (/^sb_secret_/.test(SUPABASE_KEY)) throw new Error('js/config.js ใส่ Secret key ผิดช่อง ต้องใช้ Publishable key (sb_publishable_...) เท่านั้น');
  if (!window.supabase) throw new Error('โหลดไลบรารี supabase-js ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต แล้วรีเฟรชหน้า');
  // ใช้เฉพาะ https://xxxx.supabase.co — ตัด /rest/v1/ หรือ / ท้ายที่มักติดมาตอนคัดลอก
  let base;
  try { base = new URL(SUPABASE_URL.trim()).origin; } catch { throw new Error('SUPABASE_URL ใน js/config.js ไม่ใช่ที่อยู่เว็บที่ถูกต้อง ต้องเป็นแบบ https://xxxx.supabase.co'); }
  if (/(^|\.)supabase\.com$/.test(new URL(base).hostname)) throw new Error('SUPABASE_URL ใน js/config.js เป็นลิงก์หน้า Dashboard ต้องใช้ Project URL แบบ https://xxxx.supabase.co (ดูที่ Project Settings → Data API)');
  // เปิดจากลิงก์ "ลืมรหัสผ่าน" ในอีเมล: ต้องจำไว้ก่อน supabase-js อ่านแล้วล้างที่อยู่
  const fromUrl = new URLSearchParams(location.hash.slice(1));
  let recovery = fromUrl.get('type') === 'recovery';
  let linkError = fromUrl.get('error_description');
  const client = window.supabase.createClient(base, SUPABASE_KEY.trim());
  client.auth.onAuthStateChange((e) => { if (e === 'PASSWORD_RECOVERY') recovery = true; });
  const run = async (p) => { const { data, error } = await p; if (error) throw thaiError(error); return data; };
  const applyMatch = (q, match) => { for (const [k, v] of Object.entries(match)) q = q.eq(k, v); return q; };

  return {
    mode: 'supabase',
    auth: {
      async session() { const { data } = await client.auth.getSession(); return data.session ? { user: data.session.user } : null; },
      async signIn(email, password) { return run(client.auth.signInWithPassword({ email, password })); },
      async signUp(email, password, full_name) {
        return run(client.auth.signUp({ email, password, options: { data: { full_name } } }));
      },
      async signOut() { await client.auth.signOut(); },
      onChange(cb) { client.auth.onAuthStateChange((_e, s) => cb(s)); },
      async updatePassword(password) { await run(client.auth.updateUser({ password })); recovery = false; },
      async resetPassword(email) {
        return run(client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
      },
      // เข้ามาจากลิงก์ตั้งรหัสผ่านใหม่ (ใช้ได้ครั้งเดียวต่อการเปิดหน้า) · ลิงก์หมดอายุ/ใช้แล้ว → ข้อความแจ้ง
      takeRecovery() { const r = { recovery, error: linkError ? linkError.replace(/\+/g, ' ') : null }; linkError = null; return r; },
    },
    async select(table, { cols = '*', eq = {}, in: inn = {}, gte = {}, lte = {}, order } = {}) {
      const out = [];
      for (let from = 0; ; from += 1000) {           // Supabase คืนครั้งละไม่เกิน 1000 แถว
        let q = client.from(table).select(cols);
        for (const [k, v] of Object.entries(eq)) q = q.eq(k, v);
        for (const [k, v] of Object.entries(inn)) q = q.in(k, v.length ? v : ['00000000-0000-0000-0000-000000000000']);
        for (const [k, v] of Object.entries(gte)) q = q.gte(k, v);
        for (const [k, v] of Object.entries(lte)) q = q.lte(k, v);
        if (order) q = q.order(order[0], { ascending: order[1] !== 'desc' });
        const rows = await run(q.range(from, from + 999));
        out.push(...rows);
        if (rows.length < 1000) return out;
      }
    },
    insert: (t, rows) => run(client.from(t).insert(rows).select()),
    upsert: (t, rows, onConflict) => run(client.from(t).upsert(rows, { onConflict }).select()),
    update: (t, match, patch) => run(applyMatch(client.from(t).update(patch), match).select()),
    remove: (t, match) => run(applyMatch(client.from(t).delete(), match)),
    rpc: (name, args) => run(client.rpc(name, args)),
    // ไฟล์ส่วนตัวของโรงเรียน (เช่น ไฟล์ต้นฉบับ ปพ.) ในที่เก็บแบบไม่สาธารณะ
    files: {
      async upload(path, blob) { const { error } = await client.storage.from(FILE_BUCKET).upload(path, blob, { upsert: true, contentType: blob.type || 'application/octet-stream' }); if (error) throw thaiError(error); },
      async download(path) { const { data, error } = await client.storage.from(FILE_BUCKET).download(path); if (error) { if (/not found|404|Object not found/i.test(error.message || '')) return null; throw thaiError(error); } return new Uint8Array(await data.arrayBuffer()); },
      async info(path) {
        const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''; const name = path.slice(path.lastIndexOf('/') + 1);
        const { data, error } = await client.storage.from(FILE_BUCKET).list(dir, { search: name });
        if (error) throw thaiError(error);
        const f = (data || []).find((x) => x.name === name); return f ? { size: f.metadata?.size ?? null, updated_at: f.updated_at || f.created_at } : null;
      },
      async remove(path) { const { error } = await client.storage.from(FILE_BUCKET).remove([path]); if (error) throw thaiError(error); },
    },
    subscribe(table, filter, cb) {
      const ch = client.channel(`rt-${table}-${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes',
          { event: '*', schema: 'public', table, ...(filter ? { filter: `${filter.col}=eq.${filter.val}` } : {}) },
          (p) => cb({ type: p.eventType, new: p.new, old: p.old }))
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table },   // การลบกรองไม่ได้ จึงฟังแยก
          (p) => filter && cb({ type: 'DELETE', new: {}, old: p.old }))
        .subscribe();
      return () => client.removeChannel(ch);
    },
  };
}

// ---------------------------------------------------------------------
//  โหมดทดลอง: ข้อมูลอยู่ในเบราว์เซอร์นี้ + ส่งการเปลี่ยนแปลงข้ามแท็บแบบเรียลไทม์
// ---------------------------------------------------------------------
const DEMO_KEY = 'pp-demo-v5';   // v5: เพิ่ม ผอ. ตัวอย่าง (ข้อมูลทดลองเดิมเริ่มใหม่)
export const FILE_BUCKET = 'pp-files';

// โหมดทดลอง: เก็บไฟล์ใน IndexedDB ของเบราว์เซอร์
function demoFiles() {
  const open = () => new Promise((res, rej) => { const r = indexedDB.open('pp-demo-files', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = async (mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction('f', mode); const q = fn(t.objectStore('f')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
  return {
    async upload(path, blob) { const bytes = new Uint8Array(await blob.arrayBuffer()); await tx('readwrite', (s) => s.put({ bytes, updated_at: new Date().toISOString() }, path)); },
    async download(path) { const v = await tx('readonly', (s) => s.get(path)); return v ? v.bytes : null; },
    async info(path) { const v = await tx('readonly', (s) => s.get(path)); return v ? { size: v.bytes.length, updated_at: v.updated_at } : null; },
    async remove(path) { await tx('readwrite', (s) => s.delete(path)); },
  };
}

function demoDb() {
  let state;
  try { state = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null'); } catch { state = null; }
  if (!state) state = seedDemo();
  let sessionUser = null;
  try { sessionUser = JSON.parse(sessionStorage.getItem(DEMO_KEY + '-user') || 'null'); } catch { /* ไม่มี storage */ }

  const listeners = new Set();
  let bc = null;
  try { bc = new BroadcastChannel(DEMO_KEY); } catch { /* เบราว์เซอร์ไม่รองรับ */ }

  const save = () => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(state)); } catch { /* เต็ม/ปิดไว้ */ } };
  const T = (t) => (state[t] ??= []);
  const emit = (table, type, row, remote = false) => {
    for (const l of listeners) if (l.table === table) l.fn({ table, type, row });
    if (!remote && bc) bc.postMessage({ table, type, row });
  };
  const applyRemote = ({ table, type, row }) => {
    const rows = T(table);
    const i = rows.findIndex((r) => sameRow(table, r, row));
    if (type === 'DELETE') { if (i >= 0) rows.splice(i, 1); } else if (i >= 0) rows[i] = row; else rows.push(row);
    emit(table, type, row, true);
  };
  if (bc) bc.onmessage = (e) => applyRemote(e.data);

  // คีย์หลักของแต่ละตาราง (ตารางที่ไม่มี id)
  const PK = {
    school_settings: ['id'], classroom_teachers: ['classroom_id', 'teacher_id'],
    course_teachers: ['course_id', 'teacher_id'], student_private: ['student_id'],
    item_scores: ['item_id', 'student_id'], course_results: ['course_id', 'student_id'],
    trait_scores: ['term_id', 'student_id', 'kind', 'item_no'], activity_results: ['term_id', 'student_id', 'activity'],
    homeroom_comments: ['term_id', 'student_id'], assess_detail: ['term_id', 'student_id', 'form', 'code'], growth_reference: ['ref_set', 'sex', 'basis', 'key', 'measure'],
    pp_roles: ['user_id', 'role'], pp_course_status: ['course_id'], pp_room_status: ['classroom_id', 'term_id'],
  };
  const pk = (t) => PK[t] || ['id'];
  const sameRow = (t, a, b) => pk(t).every((k) => a[k] === b[k]);
  const match = (r, m) => Object.entries(m).every(([k, v]) => String(r[k]) === String(v));
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now());
  const clone = (x) => JSON.parse(JSON.stringify(x));

  const withDefaults = (t, r) => {
    const row = { ...r };
    if (pk(t).includes('id') && !row.id) row.id = uuid();
    if ('updated_at' in row || ['daily_attendance', 'period_attendance', 'item_scores'].includes(t)) row.updated_at = new Date().toISOString();
    if (['daily_attendance', 'meal_checks', 'period_attendance', 'behavior_notes'].includes(t) && !row.recorded_by) row.recorded_by = sessionUser?.id;
    return row;
  };

  // ประวัติการแก้คะแนน (แทน trigger ใน pp_change_log.sql)
  const logChange = (t, before, after) => {
    for (const r of diffRows(t, before, after, (id) => T('assessment_items').find((x) => x.id === id))) {
      const log = T('pp_change_log');
      const row = { id: (log.at(-1)?.id ?? 0) + 1, at: new Date().toISOString(), actor: sessionUser?.id ?? null, ...r };
      log.push(row); emit('pp_change_log', 'INSERT', row);
    }
    // ประวัติการแก้ผลประจำชั้น (แทน trigger ใน pp_room_status.sql)
    for (const r of roomDiffRows(t, before, after, (term, sid) => roomOfStudent(state, term, sid))) {
      const log = T('pp_room_change_log');
      const row = { id: (log.at(-1)?.id ?? 0) + 1, at: new Date().toISOString(), actor: sessionUser?.id ?? null, ...r };
      log.push(row); emit('pp_room_change_log', 'INSERT', row);
    }
  };
  // ล็อกผลการเรียน (แทน trigger ใน pp_lock.sql) · before/after = แถวก่อน/หลัง (null = เพิ่ม/ลบ)
  const LOCK_TABLES = ['item_scores', 'assessment_items', 'course_results', 'period_attendance', 'courses', 'classrooms', 'school_settings'];
  const lockStop = (cid) => {
    const k = T('courses').find((c) => c.id === cid); const sj = T('subjects').find((x) => x.id === k?.subject_id);
    const cl = T('classrooms').find((x) => x.id === k?.classroom_id);
    const st = T('pp_course_status').find((x) => x.course_id === cid)?.status;
    throw new Error(`วิชา ${[sj?.code, sj?.name, cl ? `${cl.level}/${cl.room}` : ''].filter(Boolean).join(' ')} ล็อกอยู่ (${STATUS_LABEL[st]}) แก้ไม่ได้ ถ้าต้องแก้ ให้ถอนการส่ง ขอให้ส่งกลับ หรือให้ผู้ดูแลระบบปลดล็อก`);
  };
  const lockGuard = (t, before, after) => {
    if (!sessionUser || !LOCK_TABLES.includes(t)) return;
    const locked = (cid) => cid && isLocked(T('pp_course_status').find((x) => x.course_id === cid));
    if (t === 'school_settings') {
      if (!before || !after || (before.score_rounding ?? null) === (after.score_rounding ?? null)) return;
      const cur = T('terms').filter((x) => x.is_current).map((x) => x.id);
      const n = T('courses').filter((k) => cur.includes(k.term_id) && ['approved', 'edit_requested'].includes(T('pp_course_status').find((x) => x.course_id === k.id)?.status)).length;
      if (n) throw new Error(`เปลี่ยนวิธีปัดเศษไม่ได้ เพราะภาคเรียนปัจจุบันมีวิชาที่อนุมัติแล้ว ${n} วิชา (เกรดที่อนุมัติจะเปลี่ยนตาม)`);
      return;
    }
    if (t === 'classrooms') {                         // ลบห้อง = ลบวิชาในห้องด้วย
      if (!after) T('courses').filter((k) => k.classroom_id === before.id).forEach((k) => { if (locked(k.id)) lockStop(k.id); });
      return;
    }
    if (t === 'course_results') {                     // หมายเหตุแก้ได้ · ร/มส/ยกเว้น มส แก้ไม่ได้
      const sp = (r) => `${r?.special ?? ''}|${!!r?.ms_waived}`;
      if (sp(before) === sp(after)) return;
    }
    if (t === 'courses' && (!before || (after && Number(before.midterm_ratio) === Number(after.midterm_ratio)
      && Number(before.final_ratio) === Number(after.final_ratio)))) return;
    const courseOf = (r) => (!r ? null : t === 'item_scores' ? T('assessment_items').find((i) => i.id === r.item_id)?.course_id : t === 'courses' ? r.id : r.course_id);
    for (const cid of new Set([courseOf(after), courseOf(before)])) if (locked(cid)) lockStop(cid);
  };
  // ตรวจทั้งชุดก่อนเขียน (ฐานข้อมูลจริงไม่บันทึกเลยถ้ามีแถวใดติดล็อก)
  const lockCheck = (t, rows, keys) => rows.forEach((r) => {
    const cur = T(t).find((x) => keys.every((k) => String(x[k]) === String(r[k])));
    lockGuard(t, cur || null, cur ? { ...cur, ...r } : r);
  });
  const write = (t, row, keys) => {
    const rows = T(t);
    const i = rows.findIndex((r) => keys.every((k) => String(r[k]) === String(row[k])));
    if (i >= 0) { const before = { ...rows[i] }; rows[i] = { ...rows[i], ...row, id: rows[i].id ?? row.id }; logChange(t, before, rows[i]); emit(t, 'UPDATE', rows[i]); return rows[i]; }
    rows.push(row); logChange(t, null, row); emit(t, 'INSERT', row); return row;
  };

  // ฟังก์ชันสรุปผล (เหมือนใน schema.sql)
  const RPC = {
    daily_attendance_summary({ cid, d_from, d_to }) {
      const att = T('daily_attendance').filter((a) => a.classroom_id === cid && a.date >= d_from && a.date <= d_to);
      return T('enrollments').filter((e) => e.classroom_id === cid).map((e) => {
        // นับวันเรียนเฉพาะช่วงที่อยู่ในห้อง (เหมือน schema.sql)
        const lo = e.entered_on && e.entered_on > d_from ? e.entered_on : d_from; const hi = e.left_on && e.left_on < d_to ? e.left_on : d_to;
        const days = new Set(att.filter((a) => a.date >= lo && a.date <= hi).map((a) => a.date)).size;
        const mine = att.filter((a) => a.student_id === e.student_id);
        const c = (s) => mine.filter((a) => a.status === s).length;
        const came = c('present') + c('late');
        return { student_id: e.student_id, present: c('present'), late: c('late'), sick: c('sick'), leave: c('leave'),
          absent: c('absent'), school_days: days, pct: days ? Math.round(10000 * came / days) / 100 : null };
      });
    },
    // ผลการเรียนของนักเรียน (ต้องกรอก ≥ 2 ช่อง · เฉพาะภาคที่เปิดให้ดู · เฉพาะวิชาที่อนุมัติแล้ว) — เหมือน student_grades ใน student_grades.sql
    student_grades({ p_first, p_last, p_code }) {
      const n = (x) => String(x ?? '').trim().toLowerCase();
      if ([p_first, p_last, p_code].filter((x) => n(x)).length < 2) return [];
      const hit = T('students').filter((x) => (!n(p_code) || n(x.student_code) === n(p_code)) && (!n(p_first) || n(x.first_name) === n(p_first)) && (!n(p_last) || n(x.last_name) === n(p_last)));
      if (!hit.length) return [];
      if (hit.length > 1) return [{ matches: hit.length }];
      const st = hit[0]; const rounding = T('school_settings')[0]?.score_rounding || 'floor';
      const rooms = T('enrollments').filter((e) => e.student_id === st.id).map((e) => e.classroom_id);
      const ok = (k) => ['approved', 'edit_requested'].includes(T('pp_course_status').find((x) => x.course_id === k.id)?.status);
      return T('courses').filter((k) => rooms.includes(k.classroom_id) && T('terms').find((t) => t.id === k.term_id)?.grades_released && ok(k)).map((k) => {
        const t = T('terms').find((x) => x.id === k.term_id); const sj = T('subjects').find((x) => x.id === k.subject_id);
        const cl = T('classrooms').find((x) => x.id === k.classroom_id); const cr = T('course_results').find((x) => x.course_id === k.id && x.student_id === st.id);
        const items = T('assessment_items').filter((i) => i.course_id === k.id).sort((a, b) => a.sort_order - b.sort_order);
        const att = T('period_attendance').filter((a) => a.course_id === k.id);
        const slots = new Set(att.map((a) => `${a.date}#${a.period}`)).size;
        const came = att.filter((a) => a.student_id === st.id && ['present', 'late'].includes(a.status)).length;
        return { matches: 1, academic_year: t.academic_year, term: t.term, subject_code: sj?.code, subject_name: sj?.name, credits: sj?.credits ?? null,
          hours_per_year: sj?.hours_per_year ?? null, level: cl?.level, midterm_ratio: k.midterm_ratio, final_ratio: k.final_ratio, rounding,
          items: items.map((i) => ({ id: i.id, kind: i.kind, max_score: i.max_score, title: i.title })),
          scores: T('item_scores').filter((s) => s.student_id === st.id && items.some((i) => i.id === s.item_id)).map((s) => ({ item_id: s.item_id, score: s.score ?? null, passed: s.passed ?? null })),
          special: cr?.special || null, ms_waived: !!cr?.ms_waived, below80: slots ? 100 * came / slots < 80 : false, att_pct: slots ? Math.round(10000 * came / slots) / 100 : null };
      }).sort((a, b) => b.academic_year - a.academic_year || b.term - a.term || String(a.subject_code).localeCompare(String(b.subject_code)));
    },
    remedial_lookup({ p_first, p_last, p_code }) {
      const n = (x) => String(x ?? '').trim().toLowerCase();
      // กรอกช่องใดช่องหนึ่งก็ได้ แต่ช่องที่กรอกต้องตรงทุกช่อง · ตรงหลายคน = ไม่คืนข้อมูล บอกแค่จำนวนคน (เหมือนฟังก์ชันใน remedial_lookup.sql)
      if (!n(p_first) && !n(p_last) && !n(p_code)) return [];
      const hit = T('students').filter((x) => (!n(p_code) || n(x.student_code) === n(p_code)) && (!n(p_first) || n(x.first_name) === n(p_first)) && (!n(p_last) || n(x.last_name) === n(p_last)));
      if (!hit.length) return [];
      if (hit.length > 1) return [{ matches: hit.length }];
      const st = hit[0];
      return T('remedial_cases').filter((r) => r.student_id === st.id).map((r) => {
        const c = T('courses').find((x) => x.id === r.course_id); const sj = T('subjects').find((x) => x.id === c?.subject_id);
        const cl = T('classrooms').find((x) => x.id === (c?.classroom_id ?? r.classroom_id)); const t = T('terms').find((x) => x.id === c?.term_id);
        return { matches: 1, academic_year: t?.academic_year ?? r.legacy_year, term: t?.term ?? r.legacy_term, subject_code: sj?.code ?? r.legacy_code, subject_name: sj?.name ?? r.legacy_name, level: cl?.level,
          original_grade: r.original_grade, cause: r.cause, plan: r.plan, due_date: r.due_date, status: r.status,
          new_grade: r.status === 'approved' ? r.new_grade : null };
      });
    },
    course_attendance_summary({ crs }) {
      const course = T('courses').find((c) => c.id === crs);
      const att = T('period_attendance').filter((a) => a.course_id === crs);
      return T('enrollments').filter((e) => e.classroom_id === course?.classroom_id).map((e) => {
        // นับคาบเฉพาะช่วงที่อยู่ในห้อง (เหมือน schema.sql)
        const slots = new Set(att.filter((a) => (!e.entered_on || a.date >= e.entered_on) && (!e.left_on || a.date <= e.left_on)).map((a) => a.date + '#' + a.period)).size;
        const came = att.filter((a) => a.student_id === e.student_id && ['present', 'late'].includes(a.status)).length;
        const pct = slots ? Math.round(10000 * came / slots) / 100 : null;
        return { student_id: e.student_id, attended: came, total_periods: slots, pct, below_80: slots ? pct < 80 : false };
      });
    },
  };

  return {
    mode: 'demo',
    auth: {
      async session() { return sessionUser ? { user: sessionUser } : null; },
      async signIn(userId) {
        const p = T('profiles').find((x) => x.id === userId);
        sessionUser = { id: p.id, email: p.email };
        try { sessionStorage.setItem(DEMO_KEY + '-user', JSON.stringify(sessionUser)); } catch { /* */ }
      },
      async signUp() { throw new Error('โหมดทดลองไม่มีการสมัครสมาชิก'); },
      async updatePassword() { throw new Error('โหมดทดลองไม่มีรหัสผ่าน'); },
      async resetPassword() { throw new Error('โหมดทดลองไม่มีรหัสผ่าน'); },
      takeRecovery: () => ({ recovery: false, error: null }),
      async signOut() { sessionUser = null; try { sessionStorage.removeItem(DEMO_KEY + '-user'); } catch { /* */ } },
      onChange() {},
      demoUsers: () => clone(T('profiles')),
    },
    async select(t, { eq = {}, in: inn = {}, gte = {}, lte = {}, order } = {}) {
      let rows = T(t).filter((r) => match(r, eq)
        && Object.entries(inn).every(([k, v]) => v.map(String).includes(String(r[k])))
        && Object.entries(gte).every(([k, v]) => r[k] >= v)
        && Object.entries(lte).every(([k, v]) => r[k] <= v));
      if (order) rows = [...rows].sort((a, b) => (a[order[0]] > b[order[0]] ? 1 : -1) * (order[1] === 'desc' ? -1 : 1));
      return clone(rows);
    },
    async insert(t, rows) { lockCheck(t, rows, pk(t)); const out = rows.map((r) => write(t, withDefaults(t, r), pk(t))); save(); return clone(out); },
    async upsert(t, rows, onConflict) {
      const keys = onConflict ? onConflict.split(',').map((s) => s.trim()) : pk(t);
      lockCheck(t, rows, keys);
      const out = rows.map((r) => write(t, withDefaults(t, r), keys)); save(); return clone(out);
    },
    async update(t, m, patch) {
      T(t).filter((r) => match(r, m)).forEach((r) => lockGuard(t, r, { ...r, ...patch }));
      const out = T(t).filter((r) => match(r, m)).map((r) => { const before = { ...r }; Object.assign(r, patch); logChange(t, before, r); emit(t, 'UPDATE', r); return r; });
      save(); return clone(out);
    },
    async remove(t, m) {
      const rows = T(t); const gone = rows.filter((r) => match(r, m));
      gone.forEach((r) => lockGuard(t, r, null));
      state[t] = rows.filter((r) => !match(r, m));
      gone.forEach((r) => { logChange(t, r, null); emit(t, 'DELETE', r); }); save();
    },
    async rpc(name, args) {
      // ผู้ดูแลระบบจับคู่ครูที่ยังไม่มีบัญชีกับบัญชีจริง (เหมือน claim_teacher ใน schema.sql)
      if (name === 'claim_teacher') {
        const { placeholder, account } = args;
        for (const t of ['course_teachers', 'classroom_teachers']) {
          for (const r of T(t).filter((x) => x.teacher_id === placeholder)) {
            const add = { ...r, teacher_id: account };
            if (!T(t).some((x) => sameRow(t, x, add))) write(t, add, pk(t));
          }
          for (const r of T(t).filter((x) => x.teacher_id === placeholder)) { T(t).splice(T(t).indexOf(r), 1); emit(t, 'DELETE', r); }
        }
        const p = T('profiles').find((x) => x.id === placeholder);
        if (p) { T('profiles').splice(T('profiles').indexOf(p), 1); emit('profiles', 'DELETE', p); }
        save(); return null;
      }
      // เปลี่ยนสถานะผลการเรียน (เหมือน pp_* ใน pp_course_status.sql)
      const act = { pp_submit: 'submit', pp_withdraw: 'withdraw', pp_check: 'check', pp_return: 'return', pp_approve: 'approve', pp_admin_unlock: 'admin_unlock',
        pp_request_edit: 'request_edit', pp_allow_edit: 'allow_edit', pp_deny_edit: 'deny_edit' }[name];
      if (act) {
        const me = sessionUser?.id; if (!me) throw new Error('ต้องเข้าสู่ระบบก่อน');
        const cid = args.p_course; if (!T('courses').some((k) => k.id === cid)) throw new Error('ไม่พบวิชานี้');
        const role = T('profiles').find((x) => x.id === me)?.role; const staff = ['teacher', 'admin'].includes(role);
        const who = { admin: role === 'admin', teaches: T('course_teachers').some((x) => x.course_id === cid && x.teacher_id === me),
          academic: staff && T('pp_roles').some((x) => x.user_id === me && x.role === 'academic'),
          director: staff && T('pp_roles').some((x) => x.user_id === me && x.role === 'director') };
        const cur = T('pp_course_status').find((x) => x.course_id === cid);
        const opt = { reason: args.p_reason ?? '', onBehalf: !!args.p_on_behalf, snapshot: args.p_snapshot ?? null, students: args.p_students ?? null };
        const why = denyReason(act, cur, who, opt); if (why) throw new Error(why);
        const { row, event } = applyAction(act, cur, cid, me, opt);
        const out = write('pp_course_status', row, ['course_id']);
        const log = T('pp_approval_events'); const ev = { id: (log.at(-1)?.id ?? 0) + 1, ...event };
        log.push(ev); emit('pp_approval_events', 'INSERT', ev); save();
        return clone(out);
      }
      // เปลี่ยนสถานะผลประจำชั้นรายห้อง (เหมือน pp_room_* ใน pp_room_status.sql)
      const ract = { pp_room_submit: 'submit', pp_room_withdraw: 'withdraw', pp_room_check: 'check', pp_room_return: 'return', pp_room_approve: 'approve' }[name];
      if (ract) {
        const me = sessionUser?.id; if (!me) throw new Error('ต้องเข้าสู่ระบบก่อน');
        const { p_room: rid, p_term: tid } = args;
        const room = T('classrooms').find((c) => c.id === rid); const term = T('terms').find((t) => t.id === tid);
        if (!room || !term || room.academic_year !== term.academic_year) throw new Error('ไม่พบห้องนี้ในภาคเรียนนี้');
        const role = T('profiles').find((x) => x.id === me)?.role; const staff = ['teacher', 'admin'].includes(role);
        const who = { admin: role === 'admin', homeroom: T('classroom_teachers').some((x) => x.classroom_id === rid && x.teacher_id === me),
          academic: staff && T('pp_roles').some((x) => x.user_id === me && x.role === 'academic'),
          director: staff && T('pp_roles').some((x) => x.user_id === me && x.role === 'director') };
        const cur = T('pp_room_status').find((x) => x.classroom_id === rid && x.term_id === tid);
        const opt = { reason: args.p_reason ?? '', onBehalf: !!args.p_on_behalf, students: args.p_students ?? null };
        const why = roomDenyReason(ract, cur, who, opt); if (why) throw new Error(why);
        const { row, event } = roomApplyAction(ract, cur, rid, tid, me, opt);
        const out = write('pp_room_status', row, ['classroom_id', 'term_id']);
        const log = T('pp_room_events'); const ev = { id: (log.at(-1)?.id ?? 0) + 1, ...event };
        log.push(ev); emit('pp_room_events', 'INSERT', ev); save();
        return clone(out);
      }
      return clone(RPC[name](args));
    },
    files: demoFiles(),
    subscribe(table, filter, cb) {
      const l = { table, fn: ({ type, row }) => {
        if (filter && type !== 'DELETE' && String(row[filter.col]) !== String(filter.val)) return;
        cb({ type, new: type === 'DELETE' ? {} : row, old: type === 'DELETE' ? row : {} });
      } };
      listeners.add(l);
      return () => listeners.delete(l);
    },
    resetDemo() { try { localStorage.removeItem(DEMO_KEY); } catch { /* */ } state = seedDemo(); save(); },
  };
}

// ครอบด้วยชั้นออฟไลน์: จำข้อมูลที่อ่านไว้ · เข้าใช้ต่อได้เมื่อเน็ตหลุด · คิวบันทึกเช็กชื่อ/เช็กอาหาร
function withOffline(base) {
  if (typeof indexedDB === 'undefined') return base;
  const origin = new URL(SUPABASE_URL.trim()).origin;
  const probe = async () => {                          // เชื่อมถึงเซิร์ฟเวอร์ได้ไหม (ไม่สนว่าตอบอะไร ขอแค่ถึง)
    if (navigator.onLine === false) return false;
    try { const c = new AbortController(); setTimeout(() => c.abort(), 4000); await fetch(`${origin}/auth/v1/health`, { mode: 'no-cors', signal: c.signal, cache: 'no-store' }); return true; }
    catch { return false; }
  };
  const emit = (type, detail) => window.dispatchEvent(new CustomEvent(`wl-${type}`, { detail }));
  const layer = createOffline(base, { kv: idbKv(), probe, emit });
  window.addEventListener('online', () => layer.offline.flush().catch(() => {}));
  return layer;
}

function make() {
  if (!(SUPABASE_URL && SUPABASE_KEY)) return demoDb();
  try { return withOffline(supabaseDb()); } catch (err) {
    document.getElementById('app').innerHTML = `<div class="login"><div class="card"><h2>เชื่อมต่อฐานข้อมูลไม่ได้</h2><p>${String(err.message).replace(/</g, '&lt;')}</p></div></div>`;
    throw err;
  }
}
export const db = make();
