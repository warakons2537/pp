// สถานะผลประจำชั้นรายห้อง (ขั้นที่ 8): กติกาเดียวกับรายวิชา (course-status.js) แต่ผู้ส่งคือครูประจำชั้นของห้อง
// เหมือนฟังก์ชัน pp_room_* และ trigger pp_room_log ใน supabase/pp_room_status.sql (ใช้ในโหมดทดลอง และตัดสินว่าจะแสดงปุ่มไหน)
import { denyReason, applyAction, statusOf, isLocked, STATUS_LABEL, STATUS_CHIP, LOCKED } from './course-status.js?v=2569.11.1-64';
import { TRAIT_KINDS, ACTIVITIES } from './assess.js?v=2569.11.1-64';
import { FORMS } from './assess-forms.js?v=2569.11.1-64';

export { statusOf, isLocked, STATUS_LABEL, STATUS_CHIP, LOCKED };

// ชื่อฟังก์ชันในฐานข้อมูลของแต่ละขั้น
export const ROOM_RPC = { submit: 'pp_room_submit', withdraw: 'pp_room_withdraw', check: 'pp_room_check', return: 'pp_room_return', approve: 'pp_room_approve' };

const WORDS = [['ครูผู้สอนวิชานี้', 'ครูประจำชั้นห้องนี้'], ['สถานะของวิชา', 'สถานะของห้อง'], ['วิชานี้', 'ห้องนี้']];

// who = { homeroom, admin, academic, director } ของผู้กด · คืนข้อความเหตุผลถ้าทำไม่ได้ (ว่าง = ทำได้)
export function roomDenyReason(action, row, who, opt) {
  let m = denyReason(action, row, { ...who, teaches: !!who.homeroom }, opt);
  for (const [a, b] of WORDS) m = m.replace(a, b);
  return m;
}

// เปลี่ยนสถานะของห้อง คืน { row, event } (คีย์ = ห้อง + ภาคเรียน)
export function roomApplyAction(action, row, roomId, termId, actor, opt = {}, now) {
  const { row: r, event: e } = applyAction(action, row, null, actor, opt, now);
  delete r.course_id; delete r.snapshot; delete e.course_id;
  return { row: { ...r, classroom_id: roomId, term_id: termId }, event: { ...e, classroom_id: roomId, term_id: termId } };
}

// ---------------------------------------------------------------------
// ประวัติการแก้ผลประจำชั้น
// ---------------------------------------------------------------------
export const ROOM_LOG_TABLES = ['trait_scores', 'assess_detail', 'activity_results', 'homeroom_comments'];
const txt = (v) => (v === null || v === undefined ? null : String(v));

// before/after = แถวก่อนและหลังเขียน (null = เพิ่มใหม่/ถูกลบ) · roomOf(term, student) = ห้องของนักเรียน
export function roomDiffRows(table, before, after, roomOf = () => null) {
  if (!ROOM_LOG_TABLES.includes(table)) return [];
  const o = before || {}; const n = after || {};
  const term = n.term_id ?? o.term_id; const sid = n.student_id ?? o.student_id;
  const base = { classroom_id: roomOf(term, sid), term_id: term, student_id: sid };
  const out = [];
  const add = (field, item, a, b) => { if (txt(a) !== txt(b)) out.push({ ...base, field, item, old_value: txt(a), new_value: txt(b) }); };
  if (table === 'trait_scores') add('trait', `${n.kind ?? o.kind}.${n.item_no ?? o.item_no}`, o.score, n.score);
  if (table === 'assess_detail') add('detail', `${n.form ?? o.form} ${n.code ?? o.code}`, o.score, n.score);
  if (table === 'activity_results') {
    add('activity', n.activity ?? o.activity, o.passed, n.passed);
    add('club', n.activity ?? o.activity, o.club_name, n.club_name);
  }
  if (table === 'homeroom_comments') add('comment', null, o.comment, n.comment);
  return out.map((r) => (r.item === undefined ? { ...r, item: null } : r));
}

// ห้องของนักเรียนในปีการศึกษาของภาคนั้น (เหมือน pp_room_of): ห้องที่ยังอยู่ก่อน
export function roomOfStudent(state, termId, sid) {
  const term = (state.terms || []).find((t) => t.id === termId); if (!term) return null;
  const rooms = new Set((state.classrooms || []).filter((c) => c.academic_year === term.academic_year).map((c) => c.id));
  const list = (state.enrollments || []).filter((e) => e.student_id === sid && rooms.has(e.classroom_id))
    .sort((a, b) => (b.status === 'active') - (a.status === 'active') || String(b.entered_on ?? '').localeCompare(String(a.entered_on ?? '')));
  return list[0]?.classroom_id ?? null;
}

// ป้ายรายการในแท็บประวัติ
export function roomItemLabel(r) {
  if (r.field === 'comment') return 'ความเห็นครูประจำชั้น';
  if (r.field === 'trait') { const [k, no] = String(r.item).split('.'); return `${TRAIT_KINDS[k]?.short ?? k} ข้อ ${no}`; }
  if (r.field === 'detail') { const [f, code] = String(r.item).split(' '); return `${FORMS[f]?.short ?? f} ${code}`; }
  if (r.field === 'club') return 'ชื่อชุมนุม';
  return ACTIVITIES[r.item] ?? r.item ?? '';
}
export function roomShowValue(field, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (field === 'activity') return v === 'true' ? 'ผ่าน' : 'ไม่ผ่าน';
  return v;
}

// ตัวเลขในหน้า "วันนี้" ของภาคเรียนนี้: วิชาการ รอตรวจ · ผอ. รออนุมัติ · ครูประจำชั้น ห้องของฉันที่ถูกส่งกลับ
export function roomTodo(rows, { termId, myRoomIds = [], isAcademic, isDirector }) {
  const mine = new Set(myRoomIds); const list = rows.filter((r) => r.term_id === termId);
  return {
    review: isAcademic ? list.filter((r) => statusOf(r) === 'submitted').length : 0,
    approve: isDirector ? list.filter((r) => statusOf(r) === 'checked').length : 0,
    returned: list.filter((r) => mine.has(r.classroom_id) && ['draft', 'reopened'].includes(statusOf(r)) && r.last_reason).length,
  };
}
