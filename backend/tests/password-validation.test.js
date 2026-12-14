import assert from 'node:assert/strict';
import dns from 'dns';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

process.env.SKIP_AUTO_START = 'true';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const { app } = await import('../src/server.js');
const { default: User, USER_ROLES, PASSWORD_MIN_LENGTH, PASSWORD_MAX_UTF8_BYTES, validatePassword } =
  await import('../src/models/User.js');

const TEST_DB = 'skff_rbac_test';
const uri = process.env.MONGODB_URI;

async function connectTestDb() {
  try {
    await mongoose.connect(uri, { dbName: TEST_DB });
  } catch (err) {
    const isSrvRefused = uri.startsWith('mongodb+srv://') && err.message.includes('querySrv ECONNREFUSED');
    const dnsServers = dns.getServers();
    const onlyLoopback = dnsServers.length > 0 && dnsServers.every((s) => s === '127.0.0.1' || s === '::1');
    if (isSrvRefused && onlyLoopback) {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      await mongoose.connect(uri, { dbName: TEST_DB });
    } else {
      throw err;
    }
  }
}

async function getDbCounts(dbName) {
  const db = mongoose.connection.client.db(dbName);
  const [users, products, orders] = await Promise.all([
    db.collection('users').countDocuments(),
    db.collection('products').countDocuments(),
    db.collection('orders').countDocuments(),
  ]);
  return { users, products, orders };
}

function responseContainsPasswordField(json) {
  if (!json || typeof json !== 'object') return false;
  if ('password' in json) return true;
  if (json.user && typeof json.user === 'object' && 'password' in json.user) return true;
  return false;
}

const prevNodeEnv = process.env.NODE_ENV;
const prevResetKey = process.env.ADMIN_RESET_KEY;
const testResetKey = `test-reset-key-${Date.now()}`;

let server = null;
const createdUserIds = [];
const results = [];

try {
  await connectTestDb();
  assert.equal(mongoose.connection.readyState, 1);
  assert.equal(mongoose.connection.name, TEST_DB);
  console.log(`ATLAS_CONNECTIVITY_OK (host: ${mongoose.connection.host}, db: ${mongoose.connection.name})`);

  const skffBefore = await getDbCounts('skff');

  // Set isolated in-memory dev reset configuration for testing only
  process.env.NODE_ENV = 'development';
  process.env.ADMIN_RESET_KEY = testResetKey;

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const suffix = Date.now();
  const adminEmail = `pw_test_admin_${suffix}@example.com`;
  const initialAdminPassword = 'AdminInitialPass1!';
  const adminUser = await User.create({
    name: 'PW Test Admin',
    email: adminEmail,
    password: initialAdminPassword,
    role: USER_ROLES.ADMIN,
    isActive: true,
  });
  createdUserIds.push(adminUser._id);

  // Seed a legacy pre-existing user with a 6-char password hash directly in test DB
  const legacyEmail = `pw_test_legacy_${suffix}@example.com`;
  const legacyPassword = 'old6ch';
  const legacyHash = await bcrypt.hash(legacyPassword, 10);
  const legacyInsert = await User.collection.insertOne({
    name: 'PW Legacy Executive',
    email: legacyEmail,
    password: legacyHash,
    role: USER_ROLES.SALES_EXECUTIVE,
    tokenVersion: 0,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  createdUserIds.push(legacyInsert.insertedId);

  // 1. Unit checks on validatePassword helper (boundaries)
  const boundaryOk8 = validatePassword('Abc12345').valid;
  const boundaryOk72 = validatePassword('a'.repeat(72)).valid;
  const boundaryOkUtf8 = validatePassword('é'.repeat(36)).valid; // 72 UTF-8 bytes
  const boundaryFailUtf8 = !validatePassword('é'.repeat(37)).valid; // 74 UTF-8 bytes
  const boundaryFailEmpty = !validatePassword('').valid;
  const boundaryFailSpace = !validatePassword('        ').valid;
  results.push({
    test: '1. validatePassword boundary rules (8 chars, <=72 UTF-8 bytes, non-empty/non-whitespace)',
    actual: `min8=${boundaryOk8}, max72=${boundaryOk72}, utf8_72=${boundaryOkUtf8}, utf8_74_rej=${boundaryFailUtf8}, empty_rej=${boundaryFailEmpty}, space_rej=${boundaryFailSpace}`,
    pass: boundaryOk8 && boundaryOk72 && boundaryOkUtf8 && boundaryFailUtf8 && boundaryFailEmpty && boundaryFailSpace,
  });

  // 2. Mongoose schema rejects invalid password directly
  let schemaRejectedShort = false;
  try {
    await User.create({
      name: 'Schema Test',
      email: `schema_short_${suffix}@example.com`,
      password: '1234567',
      role: USER_ROLES.SALES_EXECUTIVE,
    });
  } catch (err) {
    schemaRejectedShort = err.name === 'ValidationError';
  }
  results.push({
    test: '2. Mongoose User schema rejects < 8 char password',
    actual: `validationError=${schemaRejectedShort}`,
    pass: schemaRejectedShort,
  });

  // Admin login to obtain JWT for /api/auth/register tests
  const adminLoginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: initialAdminPassword }),
  });
  const adminLoginJson = await adminLoginRes.json();
  assert.equal(adminLoginRes.status, 200);
  const adminToken = adminLoginJson.token;
  assert.ok(adminToken);

  // 3. Valid password registration -> 201 + login works
  const regValidEmail = `pw_test_valid_${suffix}@example.com`;
  const regValidPass = 'ValidPass123!';
  const regValidRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      name: 'Valid Exec',
      email: regValidEmail,
      password: regValidPass,
      role: USER_ROLES.SALES_EXECUTIVE,
    }),
  });
  const regValidJson = await regValidRes.json();
  if (regValidJson.user?.id) {
    createdUserIds.push(new mongoose.Types.ObjectId(regValidJson.user.id));
  }
  const validLoginRes = await fetch(`${baseUrl}/api/auth/sales-executive/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: regValidEmail, password: regValidPass }),
  });
  const validLoginJson = await validLoginRes.json();
  results.push({
    test: '3. Register with valid password (201) and login (200), no password leaked',
    actual: `reg=${regValidRes.status}, login=${validLoginRes.status}, leaked=${responseContainsPasswordField(regValidJson) || responseContainsPasswordField(validLoginJson)}`,
    pass:
      regValidRes.status === 201 &&
      validLoginRes.status === 200 &&
      Boolean(validLoginJson.token) &&
      !responseContainsPasswordField(regValidJson) &&
      !responseContainsPasswordField(validLoginJson),
  });

  // 4. Register with too-short password (7 chars) -> 400
  const regShortRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      name: 'Short Exec',
      email: `pw_test_short_${suffix}@example.com`,
      password: 'Short1!',
      role: USER_ROLES.SALES_EXECUTIVE,
    }),
  });
  const regShortJson = await regShortRes.json();
  results.push({
    test: `4. Register rejects too-short (<${PASSWORD_MIN_LENGTH} chars) password -> 400`,
    actual: `status=${regShortRes.status}, message="${regShortJson.message}"`,
    pass: regShortRes.status === 400 && regShortJson.success === false,
  });

  // 5. Register with empty password -> 400
  const regEmptyRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      name: 'Empty Exec',
      email: `pw_test_empty_${suffix}@example.com`,
      password: '',
      role: USER_ROLES.SALES_EXECUTIVE,
    }),
  });
  const regEmptyJson = await regEmptyRes.json();
  results.push({
    test: '5. Register rejects empty password -> 400',
    actual: `status=${regEmptyRes.status}, message="${regEmptyJson.message}"`,
    pass: regEmptyRes.status === 400 && regEmptyJson.success === false,
  });

  // 6. Register with whitespace-only password (8 spaces) -> 400
  const regSpaceRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      name: 'Space Exec',
      email: `pw_test_space_${suffix}@example.com`,
      password: '        ',
      role: USER_ROLES.SALES_EXECUTIVE,
    }),
  });
  const regSpaceJson = await regSpaceRes.json();
  results.push({
    test: '6. Register rejects whitespace-only password (8 spaces) -> 400',
    actual: `status=${regSpaceRes.status}, message="${regSpaceJson.message}"`,
    pass: regSpaceRes.status === 400 && regSpaceJson.success === false,
  });

  // 7. Register with oversized ASCII password (73 bytes) -> 400
  const regAscii73Res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      name: 'Oversized ASCII Exec',
      email: `pw_test_ascii73_${suffix}@example.com`,
      password: 'A'.repeat(73),
      role: USER_ROLES.SALES_EXECUTIVE,
    }),
  });
  const regAscii73Json = await regAscii73Res.json();
  results.push({
    test: `7. Register rejects oversized ASCII password (73 > ${PASSWORD_MAX_UTF8_BYTES} bytes) -> 400`,
    actual: `status=${regAscii73Res.status}, message="${regAscii73Json.message}"`,
    pass: regAscii73Res.status === 400 && regAscii73Json.success === false,
  });

  // 8. Register with oversized multi-byte UTF-8 password (37 chars = 74 bytes) -> 400
  const regUtf74Res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      name: 'Oversized UTF8 Exec',
      email: `pw_test_utf74_${suffix}@example.com`,
      password: 'é'.repeat(37),
      role: USER_ROLES.SALES_EXECUTIVE,
    }),
  });
  const regUtf74Json = await regUtf74Res.json();
  results.push({
    test: `8. Register rejects oversized multi-byte UTF-8 password (74 > ${PASSWORD_MAX_UTF8_BYTES} bytes) -> 400`,
    actual: `status=${regUtf74Res.status}, message="${regUtf74Json.message}"`,
    pass: regUtf74Res.status === 400 && regUtf74Json.success === false,
  });

  // 9. Admin reset rejects too-short, whitespace-only, and oversized passwords -> 400
  const resetHeaders = {
    'Content-Type': 'application/json',
    'x-admin-reset-key': testResetKey,
  };
  const resetShort = await fetch(`${baseUrl}/api/auth/admin/reset-password`, {
    method: 'POST',
    headers: resetHeaders,
    body: JSON.stringify({ email: adminEmail, newPassword: 'Short1!' }),
  });
  const resetSpace = await fetch(`${baseUrl}/api/auth/admin/reset-password`, {
    method: 'POST',
    headers: resetHeaders,
    body: JSON.stringify({ email: adminEmail, newPassword: '        ' }),
  });
  const resetOversized = await fetch(`${baseUrl}/api/auth/admin/reset-password`, {
    method: 'POST',
    headers: resetHeaders,
    body: JSON.stringify({ email: adminEmail, newPassword: 'é'.repeat(37) }),
  });
  results.push({
    test: '9. Admin reset-password rejects short, whitespace-only, and >72-byte passwords -> 400',
    actual: `short=${resetShort.status}, space=${resetSpace.status}, oversized=${resetOversized.status}`,
    pass: resetShort.status === 400 && resetSpace.status === 400 && resetOversized.status === 400,
  });

  // 10. Admin reset with valid password -> 200; new password logs in; old fails -> 401
  const newAdminPass = 'ResetValid123!';
  const resetValidRes = await fetch(`${baseUrl}/api/auth/admin/reset-password`, {
    method: 'POST',
    headers: resetHeaders,
    body: JSON.stringify({ email: adminEmail, newPassword: newAdminPass }),
  });
  const resetValidJson = await resetValidRes.json();
  const newLoginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: newAdminPass }),
  });
  const oldLoginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: initialAdminPassword }),
  });
  results.push({
    test: '10. Admin reset-password with valid password succeeds (200) & updates login credentials',
    actual: `reset=${resetValidRes.status}, newLogin=${newLoginRes.status}, oldLogin=${oldLoginRes.status}, leaked=${responseContainsPasswordField(resetValidJson)}`,
    pass:
      resetValidRes.status === 200 &&
      newLoginRes.status === 200 &&
      oldLoginRes.status === 401 &&
      !responseContainsPasswordField(resetValidJson),
  });

  // 11. Existing legacy user with 6-character password can still log in -> 200
  const legacyLoginRes = await fetch(`${baseUrl}/api/auth/sales-executive/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: legacyEmail, password: legacyPassword }),
  });
  const legacyLoginJson = await legacyLoginRes.json();
  results.push({
    test: '11. Existing legacy user (<8 char password) login compatibility preserved -> 200',
    actual: `status=${legacyLoginRes.status}, hasToken=${Boolean(legacyLoginJson.token)}, leaked=${responseContainsPasswordField(legacyLoginJson)}`,
    pass:
      legacyLoginRes.status === 200 &&
      Boolean(legacyLoginJson.token) &&
      !responseContainsPasswordField(legacyLoginJson),
  });

  // 12. Verify skff DB was untouched
  const skffAfter = await getDbCounts('skff');
  results.push({
    test: '12. Existing skff database counts remain completely untouched',
    actual: `before=${JSON.stringify(skffBefore)}, after=${JSON.stringify(skffAfter)}`,
    pass:
      skffBefore.users === skffAfter.users &&
      skffBefore.products === skffAfter.products &&
      skffBefore.orders === skffAfter.orders,
  });

  for (const r of results) {
    console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.test} | ${r.actual}`);
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`SUMMARY: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
} finally {
  if (prevNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = prevNodeEnv;
  }
  if (prevResetKey === undefined) {
    delete process.env.ADMIN_RESET_KEY;
  } else {
    process.env.ADMIN_RESET_KEY = prevResetKey;
  }

  if (createdUserIds.length > 0 && mongoose.connection.readyState === 1) {
    await User.deleteMany({ _id: { $in: createdUserIds } });
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
