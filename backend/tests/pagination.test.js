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
const { default: Order } = await import('../src/models/Order.js');
const { default: Quotation } = await import('../src/models/Quotation.js');
const { default: SampleRequest } = await import('../src/models/SampleRequest.js');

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

async function callApi(baseUrl, method, route, token = null, body = null) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const createdIds = {
  users: [],
  products: [],
  orders: [],
  quotations: [],
  sampleRequests: [],
};

const results = [];
let server = null;

try {
  await connectTestDb();
  assert.equal(mongoose.connection.readyState, 1);
  assert.equal(mongoose.connection.name, TEST_DB);
  console.log(`ATLAS_CONNECTIVITY_OK (host: ${mongoose.connection.host}, db: ${mongoose.connection.name})`);

  const prodDb = mongoose.connection.useDb('skff', { useCache: false });
  const skffCountsBefore = {
    users: await prodDb.collection('users').countDocuments(),
    products: await prodDb.collection('products').countDocuments(),
    orders: await prodDb.collection('orders').countDocuments(),
  };

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const tag = `pg_${Date.now()}`;
  const pass = `Pg#${Date.now()}!aB`;

  const adminUser = await User.create({
    name: 'Pagination Admin',
    email: `${tag}_admin@skff-test.local`,
    password: pass,
    role: USER_ROLES.ADMIN,
  });
  createdIds.users.push(adminUser._id);

  const execAUser = await User.create({
    name: 'Pagination Exec A',
    email: `${tag}_exec_a@skff-test.local`,
    password: pass,
    role: USER_ROLES.SALES_EXECUTIVE,
  });
  createdIds.users.push(execAUser._id);

  const execBUser = await User.create({
    name: 'Pagination Exec B',
    email: `${tag}_exec_b@skff-test.local`,
    password: pass,
    role: USER_ROLES.SALES_EXECUTIVE,
  });
  createdIds.users.push(execBUser._id);

  const admLogin = await callApi(baseUrl, 'POST', '/api/auth/admin/login', null, { email: adminUser.email, password: pass });
  const execALogin = await callApi(baseUrl, 'POST', '/api/auth/sales-executive/login', null, { email: execAUser.email, password: pass });
  const execBLogin = await callApi(baseUrl, 'POST', '/api/auth/sales-executive/login', null, { email: execBUser.email, password: pass });
  const adminToken = admLogin.data.token;
  const execAToken = execALogin.data.token;
  const execBToken = execBLogin.data.token;

  // Create 5 products (3 Flavours, 2 Fragrances) with identical createdAt to test stable tie-breaking sort
  const sameDate = new Date('2026-12-14T10:00:00.000Z');
  const insertedProducts = await Product.insertMany([
    { productName: `${tag} Flavour 1`, sku: `${tag.toUpperCase()}-F1`, category: 'Flavours', description: 'F1', price: 100, stockQuantity: 20, availabilityStatus: 'IN_STOCK', createdAt: sameDate, updatedAt: sameDate },
    { productName: `${tag} Flavour 2`, sku: `${tag.toUpperCase()}-F2`, category: 'Flavours', description: 'F2', price: 200, stockQuantity: 20, availabilityStatus: 'IN_STOCK', createdAt: sameDate, updatedAt: sameDate },
    { productName: `${tag} Flavour 3`, sku: `${tag.toUpperCase()}-F3`, category: 'Flavours', description: 'F3', price: 300, stockQuantity: 20, availabilityStatus: 'IN_STOCK', createdAt: sameDate, updatedAt: sameDate },
    { productName: `${tag} Fragrance 1`, sku: `${tag.toUpperCase()}-G1`, category: 'Fragrances', description: 'G1', price: 400, stockQuantity: 20, availabilityStatus: 'IN_STOCK', createdAt: sameDate, updatedAt: sameDate },
    { productName: `${tag} Fragrance 2`, sku: `${tag.toUpperCase()}-G2`, category: 'Fragrances', description: 'G2', price: 500, stockQuantity: 20, availabilityStatus: 'IN_STOCK', createdAt: sameDate, updatedAt: sameDate },
  ]);
  for (const p of insertedProducts) createdIds.products.push(p._id);
  const firstProductId = insertedProducts[0]._id.toString();

  // 1. First page & next page (stable sort, no duplicates or missing records)
  const p1 = await callApi(baseUrl, 'GET', `/api/products?search=${tag}&page=1&limit=2`, execAToken);
  const p2 = await callApi(baseUrl, 'GET', `/api/products?search=${tag}&page=2&limit=2`, execAToken);
  const p3 = await callApi(baseUrl, 'GET', `/api/products?search=${tag}&page=3&limit=2`, execAToken);
  const collectedIds = [
    ...p1.data.products.map((p) => p.id),
    ...p2.data.products.map((p) => p.id),
    ...p3.data.products.map((p) => p.id),
  ];
  const uniqueIds = new Set(collectedIds);

  results.push({
    test: '1. First page, next page & final page stable pagination',
    actual: `p1=${p1.data.count}, p2=${p2.data.count}, p3=${p3.data.count}, unique=${uniqueIds.size}/5, meta1=${JSON.stringify(p1.data.pagination)}`,
    pass:
      p1.status === 200 &&
      p2.status === 200 &&
      p3.status === 200 &&
      p1.data.count === 2 &&
      p2.data.count === 2 &&
      p3.data.count === 1 &&
      uniqueIds.size === 5 &&
      p1.data.pagination.totalRecords === 5 &&
      p1.data.pagination.totalPages === 3 &&
      p1.data.pagination.hasNextPage === true &&
      p1.data.pagination.hasPrevPage === false &&
      p3.data.pagination.hasNextPage === false &&
      p3.data.pagination.hasPrevPage === true,
  });

  // 2. Filtering + pagination combined
  const flavPage1 = await callApi(baseUrl, 'GET', `/api/products?search=${tag}&category=Flavours&page=1&limit=2`, execAToken);
  const flavPage2 = await callApi(baseUrl, 'GET', `/api/products?search=${tag}&category=Flavours&page=2&limit=2`, execAToken);
  results.push({
    test: '2. Filtering applied before pagination',
    actual: `totalRecords=${flavPage1.data.pagination?.totalRecords}, p1=${flavPage1.data.count}, p2=${flavPage2.data.count}`,
    pass:
      flavPage1.status === 200 &&
      flavPage2.status === 200 &&
      flavPage1.data.pagination.totalRecords === 3 &&
      flavPage1.data.pagination.totalPages === 2 &&
      flavPage1.data.count === 2 &&
      flavPage2.data.count === 1,
  });

  // 3. Invalid pagination parameters rejected with 400
  const invalidQueries = ['page=0', 'page=-1', 'page=abc', 'page=1.5', 'limit=0', 'limit=-2', 'limit=xyz'];
  const invalidStatuses = [];
  for (const q of invalidQueries) {
    const r = await callApi(baseUrl, 'GET', `/api/products?${q}`, execAToken);
    invalidStatuses.push(r.status);
  }
  results.push({
    test: '3. Invalid page/limit parameters return 400',
    actual: `statuses=${invalidStatuses.join(',')}`,
    pass: invalidStatuses.every((s) => s === 400),
  });

  // 4. Maximum limit enforcement (limit=100 -> 200, limit=101 -> 400)
  const maxOk = await callApi(baseUrl, 'GET', `/api/products?search=${tag}&limit=100`, execAToken);
  const overMax = await callApi(baseUrl, 'GET', `/api/products?search=${tag}&limit=101`, execAToken);
  results.push({
    test: '4. Maximum limit (100 allowed, 101 rejected with 400)',
    actual: `limit100=${maxOk.status}(pageSize=${maxOk.data.pagination?.pageSize}), limit101=${overMax.status}`,
    pass: maxOk.status === 200 && maxOk.data.pagination?.pageSize === 100 && overMax.status === 400,
  });

  // 5. Role-based ownership isolation before pagination (3 Orders by Exec A, 2 Orders by Exec B)
  for (let i = 1; i <= 3; i += 1) {
    const r = await callApi(baseUrl, 'POST', '/api/orders', execAToken, {
      customerName: `${tag} A Order ${i}`,
      customerEmail: 'a@skff-test.local',
      customerPhone: '+91 90000 00001',
      deliveryAddress: 'Mumbai',
      items: [{ productId: firstProductId, quantity: 1 }],
    });
    createdIds.orders.push(r.data.order.id || r.data.order._id);
  }
  for (let i = 1; i <= 2; i += 1) {
    const r = await callApi(baseUrl, 'POST', '/api/orders', execBToken, {
      customerName: `${tag} B Order ${i}`,
      customerEmail: 'b@skff-test.local',
      customerPhone: '+91 90000 00002',
      deliveryAddress: 'Delhi',
      items: [{ productId: firstProductId, quantity: 1 }],
    });
    createdIds.orders.push(r.data.order.id || r.data.order._id);
  }

  const ordA1 = await callApi(baseUrl, 'GET', '/api/orders?page=1&limit=2', execAToken);
  const ordA2 = await callApi(baseUrl, 'GET', '/api/orders?page=2&limit=2', execAToken);
  const ordAdm = await callApi(baseUrl, 'GET', `/api/orders?search=${tag}&page=1&limit=10`, adminToken);
  const allAOrdersOwnedByA = [...ordA1.data.orders, ...ordA2.data.orders].every(
    (o) => (o.createdBy?.id || o.createdBy?._id || o.createdBy) === execAUser._id.toString()
  );
  results.push({
    test: '5. Ownership filtering applied before pagination on GET /api/orders',
    actual: `execATotal=${ordA1.data.pagination?.totalRecords}(p1=${ordA1.data.count},p2=${ordA2.data.count},ownedOnly=${allAOrdersOwnedByA}), adminTotal=${ordAdm.data.pagination?.totalRecords}`,
    pass:
      ordA1.status === 200 &&
      ordA2.status === 200 &&
      ordA1.data.pagination.totalRecords === 3 &&
      ordA1.data.count === 2 &&
      ordA2.data.count === 1 &&
      allAOrdersOwnedByA &&
      ordAdm.status === 200 &&
      ordAdm.data.pagination.totalRecords === 5,
  });

  // 6. Verify pagination metadata & RBAC across users, inventory, quotations, and sample requests
  const qtB = await callApi(baseUrl, 'POST', '/api/quotations', execBToken, {
    customerName: `${tag} Quote B`,
    customerEmail: 'qb@skff-test.local',
    customerPhone: '+91 90000 00003',
    deliveryAddress: 'Pune',
    items: [{ productId: firstProductId, quantity: 2 }],
  });
  createdIds.quotations.push(qtB.data.quotation.id || qtB.data.quotation._id);

  const srB = await callApi(baseUrl, 'POST', '/api/sample-requests', execBToken, {
    customerName: `${tag} Sample B`,
    customerEmail: 'sb@skff-test.local',
    customerPhone: '+91 90000 00004',
    deliveryAddress: 'Chennai',
    items: [{ productId: firstProductId, packSize: '100 ml', quantity: 1 }],
  });
  createdIds.sampleRequests.push(srB.data.sampleRequest.id || srB.data.sampleRequest._id);

  const usersAdm = await callApi(baseUrl, 'GET', '/api/auth/users?page=1&limit=2', adminToken);
  const usersExecBlocked = await callApi(baseUrl, 'GET', '/api/auth/users?page=1&limit=2', execAToken);
  const invExec = await callApi(baseUrl, 'GET', `/api/inventory?search=${tag}&page=1&limit=3`, execAToken);
  const qtExecA = await callApi(baseUrl, 'GET', '/api/quotations?page=1&limit=5', execAToken);
  const srExecA = await callApi(baseUrl, 'GET', '/api/sample-requests?page=1&limit=5', execAToken);
  const qtAdm = await callApi(baseUrl, 'GET', `/api/quotations?search=${tag}&page=1&limit=5`, adminToken);
  const srAdm = await callApi(baseUrl, 'GET', `/api/sample-requests?search=${tag}&page=1&limit=5`, adminToken);

  results.push({
    test: '6. Pagination & RBAC verified on users, inventory, quotations, and sample requests',
    actual: `usersAdm=${usersAdm.status}(pSize=${usersAdm.data.pagination?.pageSize}), usersExec=${usersExecBlocked.status}, inv=${invExec.status}(tot=${invExec.data.pagination?.totalRecords}), qtA=${qtExecA.data.pagination?.totalRecords}, srA=${srExecA.data.pagination?.totalRecords}, qtAdm=${qtAdm.data.pagination?.totalRecords}, srAdm=${srAdm.data.pagination?.totalRecords}`,
    pass:
      usersAdm.status === 200 &&
      usersAdm.data.pagination.pageSize === 2 &&
      usersExecBlocked.status === 403 &&
      invExec.status === 200 &&
      invExec.data.pagination.totalRecords === 5 &&
      invExec.data.count === 3 &&
      qtExecA.data.pagination.totalRecords === 0 &&
      srExecA.data.pagination.totalRecords === 0 &&
      qtAdm.data.pagination.totalRecords === 1 &&
      srAdm.data.pagination.totalRecords === 1,
  });

  const skffCountsAfter = {
    users: await prodDb.collection('users').countDocuments(),
    products: await prodDb.collection('products').countDocuments(),
    orders: await prodDb.collection('orders').countDocuments(),
  };

  console.log(JSON.stringify({ testDb: TEST_DB, skffCountsBefore, skffCountsAfter, results }, null, 2));
  assert.equal(results.every((r) => r.pass), true);
  console.log('ALL_PAGINATION_TESTS_PASSED');
} finally {
  let cleanupCompleted = false;
  if (mongoose.connection.readyState === 1 && mongoose.connection.name === TEST_DB) {
    if (createdIds.sampleRequests.length) await SampleRequest.deleteMany({ _id: { $in: createdIds.sampleRequests } });
    if (createdIds.quotations.length) await Quotation.deleteMany({ _id: { $in: createdIds.quotations } });
    if (createdIds.orders.length) await Order.deleteMany({ _id: { $in: createdIds.orders } });
    if (createdIds.products.length) await Product.deleteMany({ _id: { $in: createdIds.products } });
    if (createdIds.users.length) await User.deleteMany({ _id: { $in: createdIds.users } });
    cleanupCompleted = true;
  }
  console.log(JSON.stringify({ cleanupCompleted, cleanedCount: Object.values(createdIds).flat().length }));
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
