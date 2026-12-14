// สถานะผลประจำชั้นรายห้อง (ขั้นที่ 8): กติกาเดียวกับรายวิชา แต่ผู้ส่งคือครูประจำชั้น · เทียบกับ supabase/pp_room_status.sql
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roomDenyReason, roomApplyAction, roomDiffRows, roomOfStudent, roomItemLabel, roomShowValue, roomTodo, ROOM_RPC, ROOM_LOG_TABLES } from '../js/room-status.js';
import { roomActions, splitRooms } from '../js/views/review-rooms.js';

const home = { homeroom: true }; const other = {}; const acad = { academic: true }; const dir = { director: true }; const admin = { admin: true };
const step = (a, row, who, opt) => { const why = roomDenyReason(a, row, who, opt); if (why) throw new Error(why); return roomApplyAction(a, row, 'c1', 't1', 'u1', opt, 'now').row; };

// ส่งผล: ครูประจำชั้นห้องนี้หรือผู้ดูแลระบบ · ข้อความพูดถึงห้อง ไม่ใช่วิชา
assert.equal(roomDenyReason('submit', null, other), 'ส่งผลได้เฉพาะครูประจำชั้นห้องนี้');
assert.equal(roomDenyReason('withdraw', null, other), 'ถอนการส่งได้เฉพาะครูประจำชั้นห้องนี้');
assert.equal(roomDenyReason('submit', null, admin), '');
let r = step('submit', null, home);
assert.equal(r.status, 'submitted'); assert.equal(r.classroom_id, 'c1'); assert.equal(r.term_id, 't1');
assert.ok(!('course_id' in r) && !('snapshot' in r), 'แถวของห้องไม่มีรหัสวิชาและผลที่เก็บ');
assert.match(roomDenyReason('submit', r, home), /สถานะของห้องเปลี่ยนไปแล้ว/);
assert.equal(step('withdraw', r, home).status, 'draft');
// วิชาการตรวจ / ส่งกลับมีเหตุผล · ผอ. อนุมัติ หรือวิชาการอนุมัติแทน
const back = roomApplyAction('return', r, 'c1', 't1', 'u2', { reason: ' ความเห็นครูยังว่าง ' }, 'now');
assert.equal(back.row.status, 'draft'); assert.equal(back.row.last_reason, 'ความเห็นครูยังว่าง');
assert.deepEqual([back.event.classroom_id, back.event.term_id, back.event.action, back.event.from_status], ['c1', 't1', 'return', 'submitted']);
assert.ok(!('course_id' in back.event));
r = step('check', r, acad);
assert.equal(r.status, 'checked');
assert.match(roomDenyReason('approve', r, acad), /เฉพาะ ผอ\./);
assert.equal(step('approve', r, acad, { onBehalf: true }).on_behalf, true);
assert.equal(step('approve', r, dir).status, 'approved');

// ปุ่มในหน้าตรวจ/อนุมัติ: ผ่าน ส่งกลับ อนุมัติ เท่านั้น (คำขอแก้มาในส่วนที่ 2) ชื่อฟังก์ชันของห้อง
assert.deepEqual(roomActions('academic').map((a) => a.key), ['check', 'return', 'approve']);
assert.deepEqual(roomActions('director').map((a) => a.key), ['approve', 'return']);
assert.ok(roomActions('academic').every((a) => a.rpc === ROOM_RPC[a.key]));
assert.match(roomActions('director').find((a) => a.key === 'return').why, /ครูประจำชั้น/);
const st = { c1: { status: 'submitted' }, c2: { status: 'checked' } };
const s1 = splitRooms(roomActions('academic')[0], ['c1', 'c2', 'c3'], st, acad);
assert.deepEqual(s1.ok, ['c1']); assert.equal(s1.skip.length, 2);
assert.deepEqual(splitRooms(roomActions('director')[0], ['c1', 'c2'], st, dir).ok, ['c2'], 'ผอ. อนุมัติได้เฉพาะห้องที่ตรวจแล้ว');

// ประวัติ: แถวที่ trigger จะบันทึก
assert.deepEqual(ROOM_LOG_TABLES, ['trait_scores', 'assess_detail', 'activity_results', 'homeroom_comments']);
const of = () => 'c1';
assert.deepEqual(roomDiffRows('trait_scores', null, { term_id: 't1', student_id: 's1', kind: 'trait8', item_no: 2, score: 3 }, of),
  [{ classroom_id: 'c1', term_id: 't1', student_id: 's1', field: 'trait', item: 'trait8.2', old_value: null, new_value: '3' }]);
assert.deepEqual(roomDiffRows('trait_scores', { term_id: 't1', student_id: 's1', kind: 'trait8', item_no: 2, score: 3 },
  { term_id: 't1', student_id: 's1', kind: 'trait8', item_no: 2, score: 3 }, of), [], 'ค่าเดิมไม่บันทึก');
assert.equal(roomDiffRows('assess_detail', { term_id: 't1', student_id: 's1', form: 'f', code: '1.1', score: 2 }, null, of)[0].item, 'f 1.1');
const act = roomDiffRows('activity_results', { term_id: 't1', student_id: 's1', activity: 'club', passed: null, club_name: 'หมากรุก' },
  { term_id: 't1', student_id: 's1', activity: 'club', passed: true, club_name: 'ดนตรี' }, of);
assert.deepEqual(act.map((x) => [x.field, x.old_value, x.new_value]), [['activity', null, 'true'], ['club', 'หมากรุก', 'ดนตรี']]);
assert.deepEqual(roomDiffRows('homeroom_comments', null, { term_id: 't1', student_id: 's1', comment: 'ขยัน' }, of)[0].item, null);
assert.deepEqual(roomDiffRows('daily_attendance', null, { status: 'present' }, of), [], 'เวลามาเรียนไม่บันทึก');
assert.equal(roomShowValue('activity', 'true'), 'ผ่าน'); assert.equal(roomShowValue('activity', 'false'), 'ไม่ผ่าน');
assert.equal(roomShowValue('comment', null), '—');
assert.equal(roomItemLabel({ field: 'comment' }), 'ความเห็นครูประจำชั้น');
assert.equal(roomItemLabel({ field: 'club', item: 'club' }), 'ชื่อชุมนุม');

// ห้องของนักเรียนในปีของภาคนั้น: ห้องที่ยังอยู่ก่อน
const state = { terms: [{ id: 't1', academic_year: 2569 }], classrooms: [{ id: 'old', academic_year: 2568 }, { id: 'a', academic_year: 2569 }, { id: 'b', academic_year: 2569 }],
  enrollments: [{ student_id: 's1', classroom_id: 'old', status: 'active' }, { student_id: 's1', classroom_id: 'a', status: 'moved' }, { student_id: 's1', classroom_id: 'b', status: 'active' }] };
assert.equal(roomOfStudent(state, 't1', 's1'), 'b');
assert.equal(roomOfStudent(state, 'tx', 's1'), null);

// หน้า "วันนี้"
const rows = [{ classroom_id: 'c1', term_id: 't1', status: 'submitted' }, { classroom_id: 'c2', term_id: 't1', status: 'checked' },
  { classroom_id: 'c3', term_id: 't1', status: 'draft', last_reason: 'แก้' }, { classroom_id: 'c4', term_id: 't0', status: 'submitted' }];
assert.deepEqual(roomTodo(rows, { termId: 't1', myRoomIds: ['c3'], isAcademic: true, isDirector: false }), { review: 1, approve: 0, returned: 1 });
assert.deepEqual(roomTodo(rows, { termId: 't1', myRoomIds: [], isAcademic: false, isDirector: true }), { review: 0, approve: 1, returned: 0 });

// SQL: ไม่แตะตารางของรายวิชา · ฟังก์ชันครบ · trigger ครบ 4 ตาราง · ปิดการเขียนตรง
const sql = readFileSync(new URL('../supabase/pp_room_status.sql', import.meta.url), 'utf8');
for (const f of Object.values(ROOM_RPC)) assert.match(sql, new RegExp(`function public\\.${f}\\(`), f);
for (const t of ROOM_LOG_TABLES) assert.match(sql, new RegExp(`create trigger pp_room_log[\\s\\S]*?on public\\.${t}\\b`), t);
assert.match(sql, /revoke insert, update, delete, truncate on public\.pp_room_status/);
assert.doesNotMatch(sql, /(alter|drop|delete from|update)\s+(table\s+)?public\.(pp_course_status|pp_approval_events|pp_change_log)\b/i, 'ไม่แตะตารางของรายวิชา');
assert.doesNotMatch(sql, /procedure_dummy/);
console.log('room-status ok');
