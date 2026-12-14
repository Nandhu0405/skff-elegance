import assert from 'node:assert/strict';
import dns from 'dns';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

process.env.SKIP_AUTO_START = 'true';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const { app } = await import('../src/server.js');
const { default: User, USER_ROLES } = await import('../src/models/User.js');
const { default: Product } = await import('../src/models/Product.js');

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

let server = null;
const createdUserIds = [];
const createdProductIds = [];
const results = [];

try {
  await connectTestDb();
  assert.equal(mongoose.connection.readyState, 1);
  assert.equal(mongoose.connection.name, TEST_DB);
  console.log(`ATLAS_CONNECTIVITY_OK (host: ${mongoose.connection.host}, db: ${mongoose.connection.name})`);

  const skffBefore = await getDbCounts('skff');

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const suffix = Date.now();
  const adminEmail = `img_test_admin_${suffix}@example.com`;
  const adminPassword = 'ImgTestAdmin123!';
  const adminUser = await User.create({
    name: 'Image Test Admin',
    email: adminEmail,
    password: adminPassword,
    role: USER_ROLES.ADMIN,
    isActive: true,
  });
  createdUserIds.push(adminUser._id);

  const loginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  const loginJson = await loginRes.json();
  assert.equal(loginRes.status, 200);
  const adminToken = loginJson.token;
  assert.ok(adminToken);

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminToken}`,
  };

  let skuCounter = 1;
  const makePayload = (extra = {}) => ({
    productName: `Image Test Product ${skuCounter}`,
    sku: `IMG-TEST-${suffix}-${skuCounter++}`,
    category: 'Flavours',
    description: 'Test product for image URL validation',
    price: 99.5,
    ...extra,
  });

  // 1. Valid HTTPS URL on create -> 201
  const validHttpsUrl = 'https://images.unsplash.com/photo-1590080875515-8a3a8dc5735e?auto=format&fit=crop&q=80&w=800';
  const createHttpsRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(makePayload({ image: validHttpsUrl })),
  });
  const createHttpsJson = await createHttpsRes.json();
  if (createHttpsJson.product?._id) createdProductIds.push(createHttpsJson.product._id);
  results.push({
    test: '1. Create product with valid HTTPS URL -> 201',
    actual: `status=${createHttpsRes.status}, image=${createHttpsJson.product?.image}`,
    pass: createHttpsRes.status === 201 && createHttpsJson.product?.image === validHttpsUrl,
  });

  // 2. Valid HTTP URL (trimmed) on create -> 201
  const createHttpRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(makePayload({ image: '  http://cdn.example.com/product.png  ' })),
  });
  const createHttpJson = await createHttpRes.json();
  if (createHttpJson.product?._id) createdProductIds.push(createHttpJson.product._id);
  results.push({
    test: '2. Create product with valid HTTP URL (trimmed) -> 201',
    actual: `status=${createHttpRes.status}, image=${createHttpJson.product?.image}`,
    pass:
      createHttpRes.status === 201 &&
      createHttpJson.product?.image === 'http://cdn.example.com/product.png',
  });

  // 3. Omitted image field on create preserves default '' -> 201
  const createOmittedRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(makePayload()),
  });
  const createOmittedJson = await createOmittedRes.json();
  if (createOmittedJson.product?._id) createdProductIds.push(createOmittedJson.product._id);
  results.push({
    test: '3. Create product with omitted image preserves default empty string -> 201',
    actual: `status=${createOmittedRes.status}, image="${createOmittedJson.product?.image}"`,
    pass: createOmittedRes.status === 201 && createOmittedJson.product?.image === '',
  });

  // 4. Reject unsupported schemes on create -> 400
  const unsupportedSchemes = [
    'javascript:alert(1)',
    'JAVASCRIPT:alert(document.cookie)',
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ',
    'file:///etc/passwd',
    'ftp://example.com/image.png',
    'vbscript:msgbox(1)',
  ];
  const schemeStatuses = [];
  for (const badUrl of unsupportedSchemes) {
    const res = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(makePayload({ image: badUrl })),
    });
    const json = await res.json();
    if (json.product?._id) createdProductIds.push(json.product._id);
    schemeStatuses.push({ badUrl, status: res.status });
  }
  results.push({
    test: '4. Reject javascript:, data:, file:, ftp:, vbscript: schemes on create -> 400',
    actual: schemeStatuses.map((s) => `${s.badUrl.split(':')[0]}=${s.status}`).join(', '),
    pass: schemeStatuses.every((s) => s.status === 400),
  });

  // 5. Reject malformed URLs on create -> 400
  const malformedUrls = [
    'not-a-url',
    '/images/local.png',
    '//example.com/img.png',
    'https://',
    'http://',
    'http:example.com/a.png',
    'https://bad host.com/a.png',
  ];
  const malformedStatuses = [];
  for (const badUrl of malformedUrls) {
    const res = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(makePayload({ image: badUrl })),
    });
    const json = await res.json();
    if (json.product?._id) createdProductIds.push(json.product._id);
    malformedStatuses.push({ badUrl, status: res.status });
  }
  results.push({
    test: '5. Reject malformed URLs on create -> 400',
    actual: malformedStatuses.map((s) => `${s.badUrl}=${s.status}`).join(', '),
    pass: malformedStatuses.every((s) => s.status === 400),
  });

  // 6. Reject explicitly supplied empty/whitespace/null image values on create -> 400
  const emptyValues = ['', '   ', null, 123];
  const emptyStatuses = [];
  for (const emptyVal of emptyValues) {
    const res = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(makePayload({ image: emptyVal })),
    });
    const json = await res.json();
    if (json.product?._id) createdProductIds.push(json.product._id);
    emptyStatuses.push({ val: String(emptyVal), status: res.status });
  }
  results.push({
    test: '6. Reject explicitly supplied empty, whitespace, null, or non-string image on create -> 400',
    actual: emptyStatuses.map((s) => `${JSON.stringify(s.val)}=${s.status}`).join(', '),
    pass: emptyStatuses.every((s) => s.status === 400),
  });

  // 7. Update with omitted image preserves existing URL (and existing empty image) -> 200
  const prodWithImgId = createHttpsJson.product._id;
  const prodWithoutImgId = createOmittedJson.product._id;
  const updOmitWithImg = await fetch(`${baseUrl}/api/products/${prodWithImgId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ productName: 'Updated Name Preserving Image' }),
  });
  const updOmitWithImgJson = await updOmitWithImg.json();
  const updOmitWithoutImg = await fetch(`${baseUrl}/api/products/${prodWithoutImgId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ productName: 'Updated Name Preserving Empty Image' }),
  });
  const updOmitWithoutImgJson = await updOmitWithoutImg.json();
  results.push({
    test: '7. Update with omitted image preserves existing image (URL and legacy empty string) -> 200',
    actual: `withImg=${updOmitWithImg.status} (${updOmitWithImgJson.product?.image === validHttpsUrl}), emptyImg=${updOmitWithoutImg.status} (${updOmitWithoutImgJson.product?.image === ''})`,
    pass:
      updOmitWithImg.status === 200 &&
      updOmitWithImgJson.product?.image === validHttpsUrl &&
      updOmitWithoutImg.status === 200 &&
      updOmitWithoutImgJson.product?.image === '',
  });

  // 8. Update with valid HTTP/HTTPS URL -> 200
  const nextValidUrl = 'https://cdn.example.com/updated-product.webp';
  const updValidRes = await fetch(`${baseUrl}/api/products/${prodWithImgId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ image: nextValidUrl }),
  });
  const updValidJson = await updValidRes.json();
  results.push({
    test: '8. Update with valid HTTPS URL succeeds -> 200',
    actual: `status=${updValidRes.status}, image=${updValidJson.product?.image}`,
    pass: updValidRes.status === 200 && updValidJson.product?.image === nextValidUrl,
  });

  // 9. Update with invalid scheme, malformed URL, or explicit empty string -> 400 & preserves previous image
  const updBadScheme = await fetch(`${baseUrl}/api/products/${prodWithImgId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ image: 'javascript:alert(1)' }),
  });
  const updBadData = await fetch(`${baseUrl}/api/products/${prodWithImgId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ image: 'data:text/html,<script>alert(1)</script>' }),
  });
  const updMalformed = await fetch(`${baseUrl}/api/products/${prodWithImgId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ image: 'not-a-valid-url' }),
  });
  const updEmpty = await fetch(`${baseUrl}/api/products/${prodWithImgId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ image: '' }),
  });
  const afterBadCheck = await Product.findById(prodWithImgId);
  results.push({
    test: '9. Update rejects invalid/empty image URLs -> 400 and preserves previous image',
    actual: `js=${updBadScheme.status}, data=${updBadData.status}, malformed=${updMalformed.status}, empty=${updEmpty.status}, preserved=${afterBadCheck?.image === nextValidUrl}`,
    pass:
      updBadScheme.status === 400 &&
      updBadData.status === 400 &&
      updMalformed.status === 400 &&
      updEmpty.status === 400 &&
      afterBadCheck?.image === nextValidUrl,
  });

  // 10. Mongoose schema rejects invalid image scheme directly
  let schemaRejected = false;
  try {
    await Product.create({
      productName: 'Schema Image Guard',
      sku: `IMG-SCHEMA-${suffix}`,
      category: 'Fragrances',
      description: 'Direct Mongoose validation check',
      price: 50,
      image: 'javascript:alert(1)',
    });
  } catch (err) {
    schemaRejected = err.name === 'ValidationError';
  }
  results.push({
    test: '10. Mongoose Product schema rejects unsupported URL scheme directly',
    actual: `validationError=${schemaRejected}`,
    pass: schemaRejected,
  });

  // 11. Verify skff DB untouched
  const skffAfter = await getDbCounts('skff');
  results.push({
    test: '11. Existing skff database counts remain completely untouched',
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
  if (createdProductIds.length > 0 && mongoose.connection.readyState === 1) {
    await Product.deleteMany({ _id: { $in: createdProductIds } });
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
