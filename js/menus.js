// เมนูของแอป: ชื่อ ลำดับ กลุ่ม และกติกาว่าใครเห็นเมนูไหน
// ผู้ดูแลระบบเห็นทุกเมนูเสมอ (การตั้งค่าซ่อนเมนูไม่มีผลกับผู้ดูแลระบบ)
// ครู: ถ้าผู้ดูแลระบบกำหนดเมนูรายคนไว้ (profiles.menus) ใช้ตามนั้น ไม่เช่นนั้นเห็นตามหน้าที่ที่ได้รับมอบหมาย
import { isSecondary } from './remedial.js?v=2569.11.1-62';

// ​ = จุดตัดบรรทัดที่ระบุเอง (ตัวตัดคำของเบราว์เซอร์ตัด "เช็กชื่อ" ผิดที่)
export const NAV = { home: 'วันนี้', students: 'นักเรียน', daily: 'เช็กชื่อ​ประจำวัน', backdate: 'เช็กชื่อ​ย้อนหลัง', meals: 'เช็กอาหาร​กลางวัน', health: 'น้ำหนัก-​ส่วนสูง',
  traits: 'คุณลักษณะ/​กิจกรรม', period: 'เช็กชื่อ​รายคาบ', scores: 'คะแนน​รายวิชา', remedial: 'ติดตาม 0 ร มส',
  reports: 'รายงาน A4', print: 'พิมพ์​เอกสาร ปพ.', review: 'ตรวจ​ผลการเรียน', approve: 'อนุมัติ​ผลการเรียน', setup: 'ตั้งค่าระบบ' };
export const plain = (v) => NAV[v].replace(/​/g, '');

// กลุ่มในเมนูด้านข้าง (ชื่อเมนูในนี้ต้องตรงกับหัวข้อของหน้านั้น)
export const MENU_GROUPS = [
  { key: 'class', label: 'งานประจำชั้น', items: ['students', 'daily', 'backdate', 'meals', 'health', 'traits'] },
  { key: 'teach', label: 'งานสอน', items: ['period', 'scores', 'remedial'] },
  { key: 'docs', label: 'เอกสารและรายงาน', items: ['reports', 'print'] },
];
export const GRANTABLE = MENU_GROUPS.flatMap((g) => g.items);          // เมนูที่ผู้ดูแลระบบเลือกเปิดให้ครูได้
// เมนูตามบทบาท (ตั้งค่าระบบ → บทบาท) ไม่ได้เปิดจากการกำหนดเมนูรายคน: วิชาการเห็น ตรวจผลการเรียน · ผอ. เห็น อนุมัติผลการเรียน
export const ROLE_GROUP = { key: 'acad', label: 'งานวิชาการ', items: ['review', 'approve'] };
export const MENU_ORDER = ['home', ...GRANTABLE, ...ROLE_GROUP.items, 'setup'];

// เมนูตามหน้าที่: ทุกคนเห็น วันนี้ · รายงาน · พิมพ์ / ครูประจำชั้นเห็นงานประจำชั้น / ครูผู้สอนเห็นงานสอน
export function autoMenus(ctx) {
  const s = new Set(['home', 'reports']);
  if (ctx.myClassrooms.length) ['students', 'daily', 'backdate', 'meals', 'health', 'traits', 'print'].forEach((v) => s.add(v));
  if (ctx.myCourses.length) ['period', 'scores'].forEach((v) => s.add(v));
  if (ctx.myCourses.some((k) => isSecondary(k.classroom)) || ctx.myClassrooms.some(isSecondary)) s.add('remedial');
  return s;
}

function baseMenus(ctx) {
  if (ctx.isAdmin) return new Set(MENU_ORDER.filter((v) => !ROLE_GROUP.items.includes(v)));
  const custom = ctx.me.menus;
  if (Array.isArray(custom)) return new Set(['home', ...custom.filter((v) => GRANTABLE.includes(v))]);
  return autoMenus(ctx);
}

// วิชาการและ ผอ. เปิดดูคะแนนรายวิชาได้ทุกวิชา (อ่านอย่างเดียว ถ้าไม่ได้สอนวิชานั้น)
export function allowedMenus(ctx) {
  const s = baseMenus(ctx);
  if (ctx.isAcademic) s.add('review').add('scores');
  if (ctx.isDirector) s.add('approve').add('scores');
  return s;
}

// ครูที่ยังไม่ได้รับมอบหมายอะไรเลยและผู้ดูแลระบบยังไม่ได้กำหนดเมนูให้
export const hasNoDuties = (ctx) => !ctx.isAdmin && !ctx.isAcademic && !ctx.isDirector && !Array.isArray(ctx.me.menus) && !ctx.myClassrooms.length && !ctx.myCourses.length;
