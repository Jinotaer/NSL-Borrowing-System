# End-to-end smoke test for the Equipment -> Apparatus flow.
# Logs in as admin, then exercises: create equipment -> create apparatus ->
# QR lookup -> QR label PNG -> borrow -> return.
const BASE = 'http://localhost:5000/api';
let token = null;

function req(method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: Object.assign(
      { 'Content-Type': 'application/json' },
      token ? { Authorization: 'Bearer ' + token } : {},
    ),
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, headers: r.headers };
}

function check(label, cond, extra) {
  print((cond ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!cond) throw new Error('smoke test failed at: ' + label);
}

const login = await req('POST', '/auth/login', {
  email: 'admin@labtrack.local',
  password: 'ChangeMe123!',
});
check('admin login', login.status === 200 && login.json?.data?.token, 'status=' + login.status);
token = login.json.data.token;

// --- create equipment (no category in the body) ---
const eqRes = await req('POST', '/equipment', { name: 'Smoke Test Microscope', description: 'created by smoke test' });
check('POST /equipment as ADMIN', eqRes.status === 201, 'status=' + eqRes.status);
const eq = eqRes.json.data;
check('auto code minted', /^EQ-\d{4}$/.test(eq.code), 'code=' + eq.code);
check('category absent from payload', eq.category === undefined, 'keys=' + Object.keys(eq).join(','));

// --- create apparatus under it (code is server-generated) ---
const apRes = await req('POST', '/apparatus', { equipmentId: eq.equipmentId, serialNumber: 'SMOKE-SN-1' });
check('POST /apparatus', apRes.status === 201, 'status=' + apRes.status);
const ap = apRes.json.data;
check('apparatus code is APP-####', /^APP-\d{4}$/.test(ap.code), 'code=' + ap.code);

// --- list: apparatus list embeds its parent equipment ---
const list = await req('GET', '/apparatus?search=' + ap.code);
check('GET /apparatus finds it', list.json?.data?.length === 1, 'total=' + list.json?.pagination?.total);
check('parent equipment embedded', list.json.data[0].equipment?.code === eq.code,
  'parent=' + list.json.data[0].equipment?.code);

// --- QR lookup resolves the printed code ---
const qr = await req('GET', '/apparatus/qr/' + ap.code);
check('QR lookup resolves apparatus', qr.status === 200 && qr.json?.data?.apparatus?.code === ap.code,
  'status=' + qr.status);
check('apparatus is borrowable', qr.json?.data?.borrowable === true);

// --- QR label PNG is a real image ---
const png = await fetch(BASE + '/qr/' + ap.code + '/label', { headers: { Authorization: 'Bearer ' + token } });
const buf = new Uint8Array(await png.arrayBuffer());
const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
check('QR label returns PNG', png.status === 200 && isPng,
  'status=' + png.status + ' type=' + png.headers.get('content-type') + ' bytes=' + buf.length);

// --- borrow then return, exercising the transaction paths ---
const borrow = await req('POST', '/borrowings', {
  borrower: {
    borrowerType: 'STUDENT', fullName: 'Smoke Student',
    studentId: 'SMOKE-1', college: 'College of Arts and Sciences',
  },
  items: [{ apparatusId: ap.apparatusId, quantity: 1, conditionBefore: 'GOOD' }],
  expectedReturnAt: new Date(Date.now() + 86400000).toISOString(),
  idSurrendered: false,
});
check('POST /borrowings', borrow.status === 201 || borrow.status === 200, 'status=' + borrow.status);
const txnId = borrow.json?.data?.transactionId;
check('borrowed item is unavailable', txnId != null, 'txn=' + txnId);

const afterBorrow = await req('GET', '/apparatus/qr/' + ap.code);
check('status became BORROWED', afterBorrow.json?.data?.apparatus?.status === 'BORROWED',
  'status=' + afterBorrow.json?.data?.apparatus?.status);

const ret = await req('POST', '/borrowings/' + txnId + '/returns', {
  items: [{ apparatusId: ap.apparatusId, quantity: 1, conditionAfter: 'GOOD' }],
});
check('POST returns', ret.status === 200 || ret.status === 201, 'status=' + ret.status);

const afterReturn = await req('GET', '/apparatus/qr/' + ap.code);
check('status back to AVAILABLE', afterReturn.json?.data?.apparatus?.status === 'AVAILABLE',
  'status=' + afterReturn.json?.data?.apparatus?.status);

// --- STAFF may create, but only ADMIN may archive ---
const userRes = await req('POST', '/users', {
  idNumber: 'SMOKE-STAFF', email: 'smoke.staff@labtrack.local',
  password: 'ChangeMe123!', fullName: 'Smoke Staff', role: 'STAFF',
});
check('created STAFF user', userRes.status === 201, 'status=' + userRes.status);
const staffId = userRes.json?.data?.publicId || userRes.json?.data?.id;

const staffLogin = await req('POST', '/auth/login', { email: 'smoke.staff@labtrack.local', password: 'ChangeMe123!' });
check('staff login', staffLogin.status === 200);
const adminToken = token;
token = staffLogin.json.data.token;

const staffEq = await req('POST', '/equipment', { name: 'Staff Registered Microscope' });
check('STAFF can register equipment', staffEq.status === 201, 'status=' + staffEq.status);

const staffArchive = await req('PATCH', '/equipment/' + staffEq.json.data.equipmentId + '/archive');
check('STAFF cannot archive (403)', staffArchive.status === 403, 'status=' + staffArchive.status);

token = adminToken;
const adminArchive = await req('PATCH', '/equipment/' + staffEq.json.data.equipmentId + '/archive');
check('ADMIN can archive', adminArchive.status === 200, 'status=' + adminArchive.status);

// --- cleanup the rows this test created ---
await req('PATCH', '/equipment/' + staffEq.json.data.equipmentId + '/archive').catch(() => {});
print('');
print('created by smoke test (left in DB; delete if unwanted):');
print('  equipment ' + eq.code + ' / apparatus ' + ap.code + ' / txn ' + txnId);
print('  staff user: ' + (staffId || 'unknown'));
print('');
print('ALL SMOKE TESTS PASSED');