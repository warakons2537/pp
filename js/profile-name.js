// =====================================================================
//  แก้ชื่อผู้ใช้ (profiles.full_name) — ชื่อนี้พิมพ์ลงช่องลงชื่อในเอกสารทุกฉบับ
//  - ผู้ใช้แก้ชื่อตัวเองได้ (ปุ่มรูปปากกาข้างชื่อมุมขวาบน) · ผู้ดูแลระบบแก้ชื่อให้ทุกคนได้ (ตั้งค่าระบบ → ผู้ใช้)
//  - สมัครด้วยชื่อภาษาอังกฤษ → เตือนให้แก้เป็นภาษาไทยเมื่อเข้าสู่ระบบ
//  สิทธิ์ในฐานข้อมูลมีอยู่แล้ว (policy profiles_self / profiles_admin) ไม่ต้องรัน SQL เพิ่ม
// =====================================================================
import { esc, modal, toast } from './util.js?v=2569.11.1-50';

// ตัดช่องว่างหัวท้าย · ช่องว่างกลางชื่อคงไว้ตามที่พิมพ์ (บางโรงเรียนเว้น 2 ช่องระหว่างชื่อกับนามสกุล)
export const cleanName = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
// ชื่อที่มีอักษรอังกฤษแต่ไม่มีอักษรไทยเลย = ควรแก้เป็นภาษาไทย
export const isLatinName = (s) => /[A-Za-z]/.test(s || '') && !/[฀-๿]/.test(s || '');
export const needsThaiName = (p) => !!p && p.has_account !== false && (!cleanName(p.full_name) || isLatinName(p.full_name));

// ถามชื่อใหม่ → บันทึก · คืน true เมื่อบันทึกแล้ว
export async function editName(db, p, { self = false, note = '' } = {}) {
  if (!p) return false;
  for (;;) {
    const r = await modal(self ? 'แก้ชื่อของฉัน' : `แก้ชื่อ ${p.full_name || p.email || ''}`.trim(), `
      ${note ? `<p class="small" style="margin:0;color:var(--danger,#b3261e)">${esc(note)}</p>` : ''}
      <label>ชื่อ-นามสกุล (ใช้พิมพ์ในเอกสาร)<input type="text" name="full_name" required autofocus maxlength="120" value="${esc(p.full_name || '')}" placeholder="เช่น นายวรากร ตรงต่อกิจ"></label>
      <p class="small muted" style="margin:0">ใส่คำนำหน้าและพิมพ์เป็นภาษาไทยตามที่จะให้ขึ้นในช่องลงชื่อ ${p.email ? `· บัญชี ${esc(p.email)} (อีเมลไม่เปลี่ยน)` : ''}</p>`,
    { okText: 'บันทึกชื่อ' });
    if (!r) return false;
    const name = cleanName(r.full_name);
    if (!name) { toast('กรุณากรอกชื่อ', 'err'); continue; }
    if (isLatinName(name) && !window.confirm('ชื่อยังเป็นภาษาอังกฤษ เอกสารที่พิมพ์จะขึ้นเป็นภาษาอังกฤษ บันทึกต่อหรือไม่?')) continue;
    if (name === p.full_name) return false;
    try {
      await db.update('profiles', { id: p.id }, { full_name: name });
      p.full_name = name;
      return true;
    } catch (err) { toast(err.message, 'err'); }
  }
}
