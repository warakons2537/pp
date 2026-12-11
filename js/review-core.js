// ตรวจ/อนุมัติผลการเรียน: นับผลของวิชา ตัดสินว่าใครรออะไร และปุ่มไหนกดได้ (ไม่แตะหน้าจอ ทดสอบได้)
import { statusOf, denyReason } from './course-status.js?v=2569.11.1-61';

// นับผลของวิชาจาก computeCourse(): * = คะแนนยังไม่ครบ · 0 ร มส · ยังไม่มีเกรด
export function summarize(computed) {
  const s = { n: 0, star: 0, zero: 0, r: 0, ms: 0, blank: 0 };
  for (const g of Object.values(computed || {})) {
    s.n++;
    if (g.incomplete) s.star++;
    if (g.grade === 0) s.zero++;
    else if (g.grade === 'ร') s.r++;
    else if (g.grade === 'มส') s.ms++;
    else if (g.grade === null || g.grade === undefined) s.blank++;
  }
  return s;
}

// เก็บผลตอน ผอ. อนุมัติ: เลขที่นักเรียน เกรด คะแนนรวม และช่องที่ยังว่าง
export const snapshotOf = (computed) => Object.entries(computed || {}).map(([sid, g]) => ({
  student_id: sid, grade: g.grade ?? null, total: g.total ?? null, missing: g.missing ?? 0,
}));

// สถานะที่รอคนนี้: วิชาการ = ส่งแล้วรอตรวจ (และตรวจแล้วที่อนุมัติแทนได้) · ผอ. = ตรวจแล้วรออนุมัติ
export const WAITING = { academic: ['submitted'], director: ['checked'] };
export const isWaiting = (mode, row) => WAITING[mode].includes(statusOf(row));

// ปุ่มของแต่ละหน้า (ป้าย ชื่อขั้น และอนุมัติแทนหรือไม่)
export const ACTIONS = {
  academic: [
    { key: 'check', label: 'ผ่าน', rpc: 'pp_check', style: 'btn-primary' },
    { key: 'return', label: 'ส่งกลับ', rpc: 'pp_return', style: 'btn-danger' },
    { key: 'approve', label: 'อนุมัติแทน ผอ.', rpc: 'pp_approve', onBehalf: true, style: '' },
  ],
  director: [
    { key: 'approve', label: 'อนุมัติ', rpc: 'pp_approve', style: 'btn-primary' },
    { key: 'return', label: 'ส่งกลับ', rpc: 'pp_return', style: 'btn-danger' },
  ],
};

// แบ่งวิชาที่เลือกเป็น ทำได้ / ทำไม่ได้ (พร้อมเหตุผล) · ส่งกลับใช้เหตุผลชั่วคราวเพื่อตรวจสิทธิ์อย่างเดียว
export function splitByAction(action, courseIds, statusById, who) {
  const ok = []; const skip = [];
  for (const id of courseIds) {
    const why = denyReason(action.key, statusById[id], who, { reason: 'x', onBehalf: !!action.onBehalf });
    (why ? skip : ok).push(why ? { id, why } : id);
  }
  return { ok, skip };
}

// ตัวเลขในหน้า "วันนี้": วิชาการ รอตรวจ · ผอ. รออนุมัติ · ครู วิชาของฉันที่ถูกส่งกลับ (เฉพาะวิชาของภาคเรียนปัจจุบัน)
export function todoCounts(statusRows, { courseIds, myCourseIds, isAcademic, isDirector }) {
  const term = new Set(courseIds); const mine = new Set(myCourseIds);
  const rows = statusRows.filter((r) => term.has(r.course_id));
  return {
    review: isAcademic ? rows.filter((r) => statusOf(r) === 'submitted').length : 0,
    approve: isDirector ? rows.filter((r) => statusOf(r) === 'checked').length : 0,
    returned: rows.filter((r) => mine.has(r.course_id) && ['draft', 'reopened'].includes(statusOf(r)) && r.last_reason).length,
  };
}
