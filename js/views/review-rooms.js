// ผลประจำชั้นรายห้องในหน้าตรวจผลการเรียน (วิชาการ) และอนุมัติผลการเรียน (ผอ.)
//   ห้องของภาคเรียนปัจจุบัน · สถานะ · ครูประจำชั้น · กดดูผล (หน้าคุณลักษณะ/กิจกรรม)
//   เลือกหลายห้องแล้วผ่าน/ส่งกลับ/อนุมัติพร้อมกัน · ฐานข้อมูลตรวจสิทธิ์และสถานะซ้ำทุกครั้ง
import { esc, $, toast, modal, confirmBox, roomName } from '../util.js?v=2569.11.1-64';
import { STATUS_LABEL, STATUS_CHIP, statusOf, roomDenyReason, ROOM_RPC } from '../room-status.js?v=2569.11.1-64';
import { isWaiting, ACTIONS } from '../review-core.js?v=2569.11.1-64';

const RETURN_WHY = 'เหตุผลที่ส่งกลับ (ครูประจำชั้นจะเห็นข้อความนี้)';
// ขั้นของห้องในส่วนนี้: ผ่าน · ส่งกลับ · อนุมัติ (อนุมัติแทน ผอ.) · คำขอแก้หลังอนุมัติมาในส่วนถัดไป
export const roomActions = (mode) => ACTIONS[mode].filter((a) => ROOM_RPC[a.key])
  .map((a) => ({ ...a, rpc: ROOM_RPC[a.key], ...(a.why ? { why: RETURN_WHY } : {}) }));

// แบ่งห้องที่เลือกเป็น ทำได้ / ทำไม่ได้ (พร้อมเหตุผล)
export function splitRooms(action, roomIds, statusById, who) {
  const ok = []; const skip = [];
  for (const id of roomIds) {
    const why = roomDenyReason(action.key, statusById[id], who, { reason: 'x', onBehalf: !!action.onBehalf });
    (why ? skip : ok).push(why ? { id, why } : id);
  }
  return { ok, skip };
}

// box = ที่วางส่วนนี้ · f = ตัวกรองเดียวกับรายวิชา (wait / all / สถานะ)
export async function roomSection(box, ctx, mode, f, again) {
  if (!ctx.term || !ctx.classrooms.length) return;
  let rows;
  try { rows = await ctx.db.select('pp_room_status', { eq: { term_id: ctx.term.id } }); }
  catch { return; }   // ยังไม่ได้รัน pp_room_status.sql = ไม่แสดงส่วนนี้
  const statusById = Object.fromEntries(rows.map((r) => [r.classroom_id, r]));
  const rooms = ctx.classrooms;
  const shown = f === 'wait' ? rooms.filter((c) => isWaiting(mode, statusById[c.id]))
    : f === 'all' ? rooms : rooms.filter((c) => statusOf(statusById[c.id]) === f);
  const who = { academic: !!ctx.isAcademic, director: !!ctx.isDirector, admin: false, homeroom: false };
  const acts = roomActions(mode);
  const homeroom = (c) => ctx.classroomTeacherRows.filter((x) => x.classroom_id === c.id)
    .map((x) => ctx.profileById[x.teacher_id]?.full_name).filter(Boolean).join(', ') || '—';
  const verb = mode === 'academic' ? 'ตรวจ' : 'อนุมัติ';

  box.innerHTML = `<div class="card" style="margin-bottom:12px">
    <div class="row" style="justify-content:space-between;align-items:center;gap:8px">
      <h2 style="margin:0">ผลประจำชั้น (คุณลักษณะ/กิจกรรม)</h2>
      ${shown.length ? `<span class="row" style="gap:6px;align-items:center"><span id="rr-n" class="small muted">ยังไม่ได้เลือกห้อง</span>
        ${acts.map((a, i) => `<button class="btn btn-sm ${a.style}" data-ract="${i}" disabled>${esc(a.label)}</button>`).join('')}
        ${mode === 'director' ? '<button class="btn btn-sm btn-primary" id="rr-all">อนุมัติทุกห้อง</button>' : ''}</span>` : ''}</div>
    <p class="small muted">รวมคุณลักษณะ อ่านคิดวิเคราะห์เขียน สมรรถนะ แบบประเมินละเอียด กิจกรรม และความเห็นครูประจำชั้น · ครูประจำชั้นเป็นผู้ส่งผล</p>
    ${shown.length ? `<div class="tbl-wrap"><table class="tbl tbl-card has-chk"><thead><tr><th style="width:34px"><input type="checkbox" id="rr-allbox" aria-label="เลือกทุกห้อง"></th>
      <th>ห้อง</th><th>ครูประจำชั้น</th><th>สถานะ</th><th></th></tr></thead><tbody>
      ${shown.map((c) => { const r = statusById[c.id]; const st = statusOf(r); const back = ['draft', 'reopened'].includes(st) && r?.last_reason;
        return `<tr><td class="tc-chk" data-l="เลือก"><input type="checkbox" data-rsel="${c.id}" aria-label="เลือกห้อง ${esc(roomName(c))}"></td>
        <td class="tc-ttl"><b>ห้อง ${esc(roomName(c))}</b></td>
        <td data-l="ครูประจำชั้น" class="small">${esc(homeroom(c))}</td>
        <td data-l="สถานะ"><span class="chip ${STATUS_CHIP[st]}">${esc(STATUS_LABEL[st])}</span>${back ? `<div class="small muted">ส่งกลับแล้ว: ${esc(back)}</div>` : ''}</td>
        <td class="n"><button class="btn btn-sm btn-ghost" data-ropen="${c.id}">ดูผล</button></td></tr>`; }).join('')}
      </tbody></table></div>` : `<div class="empty">${f === 'wait' ? `ตอนนี้ไม่มีห้องที่รอ${verb}` : 'ไม่มีห้องในกลุ่มนี้'}</div>`}</div>`;

  box.querySelectorAll('[data-ropen]').forEach((b) => b.addEventListener('click', () => ctx.go('traits', { room: b.dataset.ropen })));
  const boxes = () => [...box.querySelectorAll('[data-rsel]')];
  const picked = () => boxes().filter((c) => c.checked).map((c) => c.dataset.rsel);
  const sync = () => {
    const ids = picked();
    const n0 = $('#rr-n', box); if (n0) n0.textContent = ids.length ? `เลือก ${ids.length} ห้อง` : 'ยังไม่ได้เลือกห้อง';
    box.querySelectorAll('[data-ract]').forEach((b) => { const a = acts[b.dataset.ract]; const n = splitRooms(a, ids, statusById, who).ok.length;
      b.disabled = !n; b.textContent = n ? `${a.label} (${n})` : a.label; });
    const all = $('#rr-allbox', box); if (all) { const n = ids.length; all.checked = n > 0 && n === boxes().length; all.indeterminate = n > 0 && n < boxes().length; }
  };
  boxes().forEach((c) => c.addEventListener('change', sync));
  $('#rr-allbox', box)?.addEventListener('change', (e) => { boxes().forEach((c) => { c.checked = e.target.checked; }); sync(); });

  const run = async (a, ids) => {
    const { ok, skip } = splitRooms(a, ids, statusById, who);
    if (!ok.length) { toast(skip[0]?.why || 'ไม่มีห้องที่ทำขั้นนี้ได้', 'err'); return; }
    const names = ok.map((id) => `ห้อง ${roomName(ctx.classroomById[id])}`);
    let reason = '';
    if (a.why) {
      const r = await modal(`${a.label} ${ok.length} ห้อง`, `<p class="small">${names.map(esc).join('<br>')}</p>
        <label class="field">${esc(a.why)}<textarea name="reason" rows="3" required></textarea></label>`, { okText: a.label });
      if (!r) return;
      reason = String(r.reason || '').trim();
      if (!reason) { toast('ต้องเขียนเหตุผล', 'err'); return; }
    } else if (!await confirmBox(`${a.label}ผลประจำชั้น ${ok.length} ห้อง? (${names.join(', ')})${skip.length ? ` ข้าม ${skip.length} ห้องที่ทำขั้นนี้ไม่ได้` : ''}`, a.label)) return;
    let done = 0; const fail = [];
    for (const id of ok) {
      try {
        const args = { p_room: id, p_term: ctx.term.id };
        if (a.why) args.p_reason = reason;
        if (a.key === 'approve') args.p_on_behalf = !!a.onBehalf;
        await ctx.db.rpc(a.rpc, args); done++;
      } catch (err) { fail.push(`ห้อง ${roomName(ctx.classroomById[id])}: ${err.message}`); }
    }
    if (done) toast(`${a.label}แล้ว ${done} ห้อง`);
    if (fail.length) toast(`ไม่สำเร็จ ${fail.length} ห้อง · ${fail[0]}`, 'err');
    again();
  };
  box.querySelectorAll('[data-ract]').forEach((b) => b.addEventListener('click', () => run(acts[b.dataset.ract], picked())));
  const allBtn = $('#rr-all', box);
  if (allBtn) {
    const a = acts.find((x) => x.key === 'approve');
    const n = splitRooms(a, shown.map((c) => c.id), statusById, who).ok.length;
    allBtn.disabled = !n; allBtn.textContent = n ? `อนุมัติทุกห้อง (${n})` : 'อนุมัติทุกห้อง';
    allBtn.addEventListener('click', () => run(a, shown.map((c) => c.id)));
  }
  sync();
}
