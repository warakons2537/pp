// ประวัติการแก้คะแนน (ขั้นที่ 2 ของการล็อกผลการเรียน)
// diffRows = ตรรกะเดียวกับ trigger ใน supabase/pp_change_log.sql (ใช้ในโหมดทดลอง) · ส่วนที่เหลือใช้แสดงผลในแท็บ "ประวัติ"

export const FIELD_LABEL = { score: 'คะแนน', passed: 'ผ/มผ', special: 'ร/มส', ms_waived: 'ยกเว้น มส',
  max_score: 'คะแนนเต็ม', item_add: 'เพิ่มช่อง', item_del: 'ลบช่อง', ratio: 'สัดส่วนระหว่างภาค:ปลายภาค' };

const txt = (v) => (v === null || v === undefined ? null : String(v));
const differ = (a, b) => txt(a) !== txt(b);
export const itemLabel = (it) => (it.kind === 'indicator' ? (it.code || it.title) : (it.title || it.code)) ?? null;

// before/after = แถวก่อนและหลังเขียน (null = เพิ่มใหม่/ถูกลบ) · itemById ใช้หาช่องของคะแนน
export function diffRows(table, before, after, itemById = () => null) {
  const o = before || {}; const n = after || {};
  const out = [];
  if (table === 'item_scores') {
    const it = itemById(n.item_id ?? o.item_id); if (!it) return out;
    for (const f of ['score', 'passed']) if (differ(o[f], n[f])) {
      out.push({ course_id: it.course_id, student_id: n.student_id ?? o.student_id, item_id: it.id, item_title: itemLabel(it), field: f, old_value: txt(o[f]), new_value: txt(n[f]) });
    }
  } else if (table === 'assessment_items') {
    const it = after || before; const base = { course_id: it.course_id, student_id: null, item_id: it.id, item_title: itemLabel(it) };
    if (!before) out.push({ ...base, field: 'item_add', old_value: null, new_value: txt(n.max_score) });
    else if (!after) out.push({ ...base, field: 'item_del', old_value: txt(o.max_score), new_value: null });
    else if (differ(o.max_score, n.max_score)) out.push({ ...base, field: 'max_score', old_value: txt(o.max_score), new_value: txt(n.max_score) });
  } else if (table === 'courses') {
    if (before && after && (differ(o.midterm_ratio, n.midterm_ratio) || differ(o.final_ratio, n.final_ratio))) {
      out.push({ course_id: n.id, student_id: null, item_id: null, item_title: null, field: 'ratio',
        old_value: `${o.midterm_ratio}:${o.final_ratio}`, new_value: `${n.midterm_ratio}:${n.final_ratio}` });
    }
  } else if (table === 'course_results') {
    const base = { course_id: n.course_id ?? o.course_id, student_id: n.student_id ?? o.student_id, item_id: null, item_title: null };
    if (differ(o.special, n.special)) out.push({ ...base, field: 'special', old_value: txt(o.special), new_value: txt(n.special) });
    if (!!o.ms_waived !== !!n.ms_waived) out.push({ ...base, field: 'ms_waived', old_value: String(!!o.ms_waived), new_value: String(!!n.ms_waived) });
  }
  return out;
}

// ค่าที่แสดงในตาราง: ว่าง = —, ผ/มผ, ยกเว้น/ไม่ยกเว้น, ตัดศูนย์ท้ายทศนิยม (8.50 → 8.5)
export function showValue(field, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (field === 'passed') return v === 'true' ? 'ผ' : 'มผ';
  if (field === 'ms_waived') return v === 'true' ? 'ยกเว้น' : 'ไม่ยกเว้น';
  if (/^-?\d+\.\d+$/.test(v)) return String(Number(v));
  return v;
}
