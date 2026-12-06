// Acceptance test for phone + name validation (shared with the browser code).
import { normalizePhone, validName } from '../src/scripts/phone.js';
const cases = [
  ['12345', false], ['5123456789', false],
  ['+91 98765 43210', true], ['09876543210', true], ['9876543210', true],
  ['919876543210', true], ['98765-43210', true], ['+91 5876543210', false], ['987654321', false],
];
let fail = 0;
for (const [v, want] of cases) {
  const got = normalizePhone(v) !== null;
  console.log(`${got === want ? 'PASS' : 'FAIL'}  phone ${JSON.stringify(v)} → ${normalizePhone(v)}`);
  if (got !== want) fail++;
}
for (const [v, want] of [['Rahul K', true], ['A', false], ['Robert1', false], ['ராகுல்', true]]) {
  const got = validName(v);
  console.log(`${got === want ? 'PASS' : 'FAIL'}  name ${JSON.stringify(v)} → ${got}`);
  if (got !== want) fail++;
}
process.exit(fail ? 1 : 0);
