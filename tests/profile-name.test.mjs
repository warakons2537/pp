// ทดสอบแก้ชื่อผู้ใช้:  node tests/profile-name.test.mjs
import assert from 'node:assert/strict';
import { cleanName, isLatinName, needsThaiName } from '../js/profile-name.js';

assert.equal(cleanName('  นายวรากร  ตรงต่อกิจ \n'), 'นายวรากร  ตรงต่อกิจ');   // ช่องว่างกลางชื่อคงไว้
assert.equal(isLatinName('Warakorn Trongtorkit'), true);
assert.equal(isLatinName('นายวรากร ตรงต่อกิจ'), false);
assert.equal(isLatinName('นาย John ใจดี'), false);                             // มีภาษาไทยแล้ว ไม่เตือน
assert.equal(needsThaiName({ full_name: 'warakon' }), true);
assert.equal(needsThaiName({ full_name: '' }), true);
assert.equal(needsThaiName({ full_name: 'ครูวิชาการ' }), false);
assert.equal(needsThaiName({ full_name: 'Somchai', has_account: false }), false);   // รายชื่อที่ยังไม่มีบัญชี ไม่ต้องเตือน
console.log('profile-name ok');
