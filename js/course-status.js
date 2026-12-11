// สถานะผลการเรียนรายวิชา: ชื่อสถานะ และกติกาเปลี่ยนสถานะ (เหมือนฟังก์ชัน pp_* ใน supabase/pp_course_status.sql)
// ใช้ในโหมดทดลอง และใช้ตัดสินว่าจะแสดงปุ่มไหน (ฐานข้อมูลจริงตรวจซ้ำเสมอ)

export const STATUS_LABEL = {
  draft: 'กำลังกรอก', submitted: 'ส่งแล้ว รอวิชาการ', checked: 'ตรวจแล้ว รอ ผอ.',
  approved: 'อนุมัติแล้ว', edit_requested: 'ขอแก้ไข รอพิจารณา', reopened: 'เปิดให้แก้',
};
export const STATUS_CHIP = {
  draft: '', submitted: 'chip-info', checked: 'chip-info', approved: 'chip-ok', edit_requested: 'chip-warn', reopened: 'chip-warn',
};
export const ACTION_LABEL = { submit: 'ส่งผล', withdraw: 'ถอนการส่ง', check: 'ผ่าน', return: 'ส่งกลับ', approve: 'อนุมัติ', admin_unlock: 'ปลดล็อกฉุกเฉิน',
  request_edit: 'ขอแก้ไข', allow_edit: 'อนุญาตให้แก้', deny_edit: 'ไม่อนุญาตให้แก้' };

// สถานะที่ล็อกการแก้คะแนน (เหมือน pp_is_locked ใน supabase/pp_lock.sql)
export const LOCKED = ['submitted', 'checked', 'approved', 'edit_requested'];
export const isLocked = (row) => LOCKED.includes(statusOf(row));

// แถวสถานะของวิชา (ไม่มีแถว = กำลังกรอก)
export const statusOf = (row) => row?.status || 'draft';

// สถานะต้นทางที่ทำแต่ละขั้นได้ และปลายทาง ('back' = กำลังกรอก หรือเปิดให้แก้ถ้ามาจากคำขอแก้)
const RULES = {
  submit: { from: ['draft', 'reopened'], to: 'submitted' },
  withdraw: { from: ['submitted'], to: 'back' },
  check: { from: ['submitted'], to: 'checked' },
  return: { from: ['submitted', 'checked'], to: 'back' },
  approve: { from: ['checked'], to: 'approved' },
  admin_unlock: { from: LOCKED, to: 'reopened' },
  // ขอแก้หลังอนุมัติ (เหมือน pp_request_edit / pp_allow_edit / pp_deny_edit ใน supabase/pp_edit_request.sql)
  request_edit: { from: ['approved'], to: 'edit_requested' },
  allow_edit: { from: ['edit_requested'], to: 'reopened' },
  deny_edit: { from: ['edit_requested'], to: 'approved' },
};

// who = { teaches, admin, academic, director } ของผู้กด · คืนข้อความเหตุผลถ้าทำไม่ได้ (ว่าง = ทำได้)
export function denyReason(action, row, who, { reason = '', onBehalf = false } = {}) {
  const st = statusOf(row);
  if (action === 'submit' && !(who.admin || who.teaches)) return 'ส่งผลได้เฉพาะครูผู้สอนวิชานี้';
  if (action === 'withdraw' && !(who.admin || who.teaches)) return 'ถอนการส่งได้เฉพาะครูผู้สอนวิชานี้';
  if (action === 'check' && !who.academic) return 'ตรวจผลได้เฉพาะวิชาการ';
  if (action === 'return') {
    if (!String(reason).trim()) return 'ต้องเขียนเหตุผลที่ส่งกลับ';
    if (st === 'submitted' && !who.academic) return 'ส่งกลับได้เฉพาะวิชาการ';
    if (st === 'checked' && !who.director) return 'ส่งกลับได้เฉพาะ ผอ.';
  }
  if (action === 'approve') {
    if (onBehalf && !who.academic) return 'อนุมัติแทน ผอ. ได้เฉพาะวิชาการ';
    if (!onBehalf && !who.director) return 'อนุมัติได้เฉพาะ ผอ.';
  }
  if (action === 'admin_unlock') {
    if (!who.admin) return 'ปลดล็อกฉุกเฉินได้เฉพาะผู้ดูแลระบบ';
    if (!String(reason).trim()) return 'ต้องเขียนเหตุผลที่ปลดล็อก';
    if (!LOCKED.includes(st)) return `วิชานี้ไม่ได้ล็อกอยู่ (ตอนนี้: ${STATUS_LABEL[st]})`;
  }
  if (action === 'request_edit') {
    if (!(who.admin || who.teaches)) return 'ขอแก้ไขได้เฉพาะครูผู้สอนวิชานี้';
    if (!String(reason).trim()) return 'ต้องเขียนเหตุผลที่ขอแก้ไข';
  }
  if (action === 'allow_edit') {
    if (onBehalf && !who.academic) return 'อนุญาตแทน ผอ. ได้เฉพาะวิชาการ';
    if (!onBehalf && !who.director) return 'อนุญาตให้แก้ได้เฉพาะ ผอ.';
  }
  if (action === 'deny_edit') {
    if (!(who.director || who.academic)) return 'ไม่อนุญาตคำขอแก้ได้เฉพาะ ผอ. หรือวิชาการ';
    if (!String(reason).trim()) return 'ต้องเขียนเหตุผลที่ไม่อนุญาต';
  }
  if (!RULES[action]) return 'ไม่รู้จักขั้นนี้';
  if (!RULES[action].from.includes(st)) return `ทำขั้นนี้ไม่ได้ เพราะสถานะของวิชาเปลี่ยนไปแล้ว (ตอนนี้: ${STATUS_LABEL[st]})`;
  return '';
}

// เปลี่ยนสถานะ (ตรวจด้วย denyReason ก่อน) คืน { row, event }
export function applyAction(action, row, courseId, actor, { reason = null, onBehalf = false, snapshot = null, students = null } = {}, now = new Date().toISOString()) {
  const cur = { course_id: courseId, status: 'draft', reopened: false, on_behalf: false, ...(row || {}) };
  const from = statusOf(cur);
  const dest = RULES[action].to === 'back' ? (cur.reopened ? 'reopened' : 'draft') : RULES[action].to;
  const next = { ...cur, status: dest, last_by: actor, updated_at: now };
  if (action === 'submit') Object.assign(next, { submitted_by: actor, submitted_at: now, checked_by: null, checked_at: null,
    approved_by: null, approved_at: null, on_behalf: false, last_reason: null });
  if (action === 'check') Object.assign(next, { checked_by: actor, checked_at: now });
  if (action === 'approve') Object.assign(next, { approved_by: actor, approved_at: now, on_behalf: !!onBehalf, snapshot, reopened: false });
  const withReason = ['return', 'admin_unlock', 'request_edit', 'deny_edit'];
  if (withReason.includes(action)) next.last_reason = String(reason).trim();
  if (action === 'admin_unlock' || action === 'allow_edit') next.reopened = true;
  if (action === 'allow_edit') next.last_reason = null;   // เปิดให้แก้ตามคำขอ (ไม่ใช่ถูกส่งกลับ)
  const event = { at: now, actor, course_id: courseId, action, from_status: from, to_status: dest,
    reason: withReason.includes(action) ? String(reason).trim() : null,
    on_behalf: ['approve', 'allow_edit'].includes(action) && !!onBehalf,
    students: action === 'request_edit' && students?.length ? [...students] : null };
  return { row: next, event };
}
