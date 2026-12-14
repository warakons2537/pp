// คำเตือนในหน้าพิมพ์ ปพ. (บนจอเท่านั้น ไม่ลงกระดาษ): ยังไม่อนุมัติกี่วิชา · อนุมัติครบแล้วเสนอวันที่อนุมัติผลการเรียน
// ไม่ขวางการพิมพ์ตามกติกาเดิม · ยังไม่ได้รัน pp_course_status.sql = ไม่แสดงอะไร
import { esc, thaiDate, toast } from '../util.js?v=2569.11.1-64';
import { approvalSummary } from '../approval-print.js?v=2569.11.1-64';

// box = กล่องที่จะใส่คำเตือน · room/term = ห้องและภาคเรียนที่กำลังพิมพ์
export async function fillApprovalNote(box, ctx, room, term) {
  if (!box || !room || !term) return;
  let courses; let rows; let evs;
  try {
    courses = term.id === ctx.term?.id ? ctx.courses.filter((k) => k.classroom_id === room.id)
      : await ctx.db.select('courses', { eq: { classroom_id: room.id, term_id: term.id } });
    if (!courses.length) return;
    const ids = courses.map((k) => k.id);
    [rows, evs] = await Promise.all([ctx.db.select('pp_course_status', { in: { course_id: ids } }),
      ctx.db.select('pp_approval_events', { eq: { action: 'approve' }, in: { course_id: ids } })]);
  } catch { return; }
  if (!box.isConnected) return;
  const sum = approvalSummary(courses, rows, evs);
  const name = (k) => k.subject?.code || ctx.subjectById?.[k.subject_id]?.code || 'วิชา';
  if (sum.pending.length) {
    const list = sum.pending.map(name);
    box.innerHTML = `<div class="notice" role="status">
      ⚠ ยังไม่อนุมัติ ${sum.pending.length} จาก ${sum.total} วิชา (${esc(list.slice(0, 6).join(', '))}${list.length > 6 ? '…' : ''}) · พิมพ์ได้ แต่เกรดของวิชาเหล่านี้อาจยังเปลี่ยน</div>`;
    return;
  }
  const d = sum.lastApproveDate;
  const canSet = ctx.isAdmin && d && term.approve_date !== d;
  box.innerHTML = `<div class="notice" style="background:var(--green-wash)" role="status">
    ✓ อนุมัติครบ ${sum.total} วิชาแล้ว${d ? ` · ผอ. อนุมัติวิชาสุดท้ายเมื่อ ${thaiDate(d)}` : ''}${canSet ? ` · วันที่อนุมัติผลการเรียนที่ตั้งไว้: ${term.approve_date ? thaiDate(term.approve_date) : 'ยังไม่ได้ตั้ง'}
      <button type="button" class="btn btn-sm" id="appr-use" style="margin-left:6px">ใช้วันที่ ${thaiDate(d, true)}</button>` : ''}</div>`;
  box.querySelector('#appr-use')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      await ctx.db.update('terms', { id: term.id }, { approve_date: d });
      term.approve_date = d;
      toast(`ตั้งวันที่อนุมัติผลการเรียนเป็น ${thaiDate(d)} แล้ว`);
      await ctx.refresh?.().catch(() => {});
      fillApprovalNote(box, ctx, room, term);
    } catch (err) { toast(err.message, 'err'); e.currentTarget.disabled = false; }
  });
}
