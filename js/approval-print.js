// ขั้นที่ 7 ของการล็อกผลการเรียน: สถานะการอนุมัติในหน้าพิมพ์ ปพ. และรายงานการแก้ไขผลการเรียนหลังอนุมัติ
// ส่วนคำนวณล้วน (ไม่แตะหน้าจอ) ทดสอบได้ใน tests/approval-print.test.mjs
import { statusOf } from './course-status.js?v=2569.11.1-64';
import { iso } from './util.js?v=2569.11.1-64';

// ผลที่อนุมัติแล้ว = อนุมัติแล้ว หรือกำลังขอแก้ (เกรดยังเป็นของที่อนุมัติ และยังล็อกอยู่)
export const APPROVED = ['approved', 'edit_requested'];
export const isApproved = (row) => APPROVED.includes(statusOf(row));

// courses = วิชาของห้องในภาคนั้น · statusRows = pp_course_status · approveEvents = pp_approval_events ที่ action = approve
// คืน { total, pending: วิชาที่ยังไม่อนุมัติ, lastApproveDate: วันที่ ผอ. อนุมัติวิชาสุดท้าย (เมื่ออนุมัติครบ) }
export function approvalSummary(courses, statusRows, approveEvents = []) {
  const byId = new Map(statusRows.map((r) => [r.course_id, r]));
  const pending = courses.filter((k) => !isApproved(byId.get(k.id)));
  let lastApproveDate = null;
  if (courses.length && !pending.length) {
    const ids = new Set(courses.map((k) => k.id));
    // วันที่อนุมัติล่าสุดของแต่ละวิชา แล้วเอาวันที่ช้าสุด (วิชาสุดท้ายที่ ผอ. อนุมัติ)
    const last = new Map();
    for (const e of approveEvents) if (e.action === 'approve' && ids.has(e.course_id) && (!last.has(e.course_id) || e.at > last.get(e.course_id))) last.set(e.course_id, e.at);
    if (last.size === ids.size) lastApproveDate = iso(new Date([...last.values()].sort().at(-1)));
  }
  return { total: courses.length, pending, lastApproveDate };
}

// รายการแก้หลังอนุมัติ แบ่งเป็นรอบตามคำขอแก้ / การปลดล็อกฉุกเฉิน
// events = pp_approval_events ของวิชานั้น · changes = pp_change_log ของวิชานั้น
// คืน null ถ้าวิชายังไม่เคยอนุมัติ · ไม่งั้นคืน [{ request, allow, reapprove, rows }] เรียงตามเวลา
export function editRounds(events, changes) {
  const evs = [...events].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : (a.id ?? 0) - (b.id ?? 0)));
  const first = evs.find((e) => e.action === 'approve');
  if (!first) return null;
  const rounds = [];
  let cur = null;
  const open = (request) => { cur = { request, allow: null, reapprove: null, rows: [] }; rounds.push(cur); return cur; };
  const after = evs.filter((e) => e.at > first.at || (e.at === first.at && (e.id ?? 0) > (first.id ?? 0)));
  const log = [...changes].filter((c) => c.at > first.at).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : (a.id ?? 0) - (b.id ?? 0)));
  // เดินตามเวลา: เหตุการณ์ขั้นตอนกับการแก้คะแนนสลับกัน
  let i = 0;
  for (const c of log) {
    for (; i < after.length && after[i].at <= c.at; i += 1) step(after[i]);
    (cur && !cur.reapprove ? cur : open(null)).rows.push(c);
  }
  for (; i < after.length; i += 1) step(after[i]);
  return rounds.filter((r) => r.rows.length || r.allow);

  function step(e) {
    if (e.action === 'request_edit' || e.action === 'admin_unlock') open(e);
    else if (e.action === 'allow_edit' && cur && !cur.reapprove) cur.allow = e;
    else if (e.action === 'approve' && cur && !cur.reapprove) cur.reapprove = e;
  }
}
