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
const { TEXT_LIMITS } = await import('../src/utils/textValidation.js');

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
  const [users, products, orders, quotations, sampleRequests] = await Promise.all([
    db.collection('users').countDocuments(),
    db.collection('products').countDocuments(),
    db.collection('orders').countDocuments(),
    db.collection('quotations').countDocuments(),
    db.collection('samplerequests').countDocuments(),
  ]);
  return { users, products, orders, quotations, sampleRequests };
}

let server = null;
const createdUserIds = [];
const createdProductIds = [];
const createdOrderIds = [];
const createdQuotationIds = [];
const createdSampleIds = [];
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
  const adminEmail = `ih_admin_${suffix}@example.com`;
  const adminPass = 'InputHarden1!';
  const adminUser = await User.create({
    name: 'Input Hardening Admin',
    email: adminEmail,
    password: adminPass,
    role: USER_ROLES.ADMIN,
    isActive: true,
  });
  createdUserIds.push(adminUser._id);

  const testProduct = await Product.create({
    productName: `Harden Product ${suffix}`,
    sku: `IH-${suffix}`,
    category: 'Flavours',
    description: 'Isolated test product for input hardening',
    packSizes: ['1 kg'],
    availabilityStatus: 'IN_STOCK',
    stockQuantity: 100,
    price: 55.25,
    isActive: true,
  });
  createdProductIds.push(testProduct._id);
  const productId = testProduct._id.toString();

  const loginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPass }),
  });
  const loginJson = await loginRes.json();
  assert.equal(loginRes.status, 200);
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${loginJson.token}`,
  };

  // ==============================================================
  // 1. quotationController.js applyAdminItemPricing unitPrice hardening
  // ==============================================================
  const quotRes = await fetch(`${baseUrl}/api/quotations`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'Pricing Test Client',
      customerEmail: `ih_q_${suffix}@example.com`,
      customerPhone: '9876543210',
      deliveryAddress: 'Mumbai',
      items: [{ productId, quantity: 3, packSize: '1 kg' }],
    }),
  });
  const quotJson = await quotRes.json();
  assert.equal(quotRes.status, 201);
  const quotId = quotJson.quotation._id;
  createdQuotationIds.push(quotId);

  const badUnitPrices = [undefined, null, true, false, '', '   ', [], {}];
  const badPriceStatuses = [];
  for (const badPrice of badUnitPrices) {
    const itemEntry = badPrice === undefined ? { productId } : { productId, unitPrice: badPrice };
    const r = await fetch(`${baseUrl}/api/quotations/${quotId}`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ items: [itemEntry] }),
    });
    badPriceStatuses.push(r.status);
  }

  // Valid numeric string ("145.50") must succeed and compute 3 * 145.50 = 436.50
  const goodPriceStrRes = await fetch(`${baseUrl}/api/quotations/${quotId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({
      status: 'QUOTED',
      items: [{ productId, unitPrice: '145.50' }],
    }),
  });
  const goodPriceStrJson = await goodPriceStrRes.json();
  results.push({
    test: '1. quotationController unitPrice rejects undefined/null/boolean/empty/array/object (400) & preserves numeric string (200)',
    actual: `badStatuses=${JSON.stringify(badPriceStatuses)}, validStrStatus=${goodPriceStrRes.status}, total=${goodPriceStrJson.quotation?.totalAmount}`,
    pass:
      badPriceStatuses.every((s) => s === 400) &&
      goodPriceStrRes.status === 200 &&
      goodPriceStrJson.quotation?.totalAmount === 436.5,
  });

  // ==============================================================
  // 2. quantity hardening across Order, Quotation, SampleRequest
  // ==============================================================
  const badQuantities = [true, false, null, undefined, '', '   ', 0, -1, '1.5', [], {}];
  const ordBadQ = [];
  const quotBadQ = [];
  const sampBadQ = [];

  for (const q of badQuantities) {
    const itemOrd = q === undefined ? { productId } : { productId, quantity: q };
    const rOrd = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        customerName: 'Qty Test',
        customerEmail: `qty_o_${suffix}@example.com`,
        customerPhone: '9876543210',
        deliveryAddress: 'Mumbai',
        items: [itemOrd],
      }),
    });
    const jOrd = await rOrd.json();
    if (jOrd.order?._id) createdOrderIds.push(jOrd.order._id);
    ordBadQ.push(rOrd.status);

    const rQuot = await fetch(`${baseUrl}/api/quotations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        customerName: 'Qty Test',
        customerEmail: `qty_q_${suffix}@example.com`,
        customerPhone: '9876543210',
        deliveryAddress: 'Mumbai',
        items: [itemOrd],
      }),
    });
    const jQuot = await rQuot.json();
    if (jQuot.quotation?._id) createdQuotationIds.push(jQuot.quotation._id);
    quotBadQ.push(rQuot.status);

    const itemSamp = q === undefined ? { productId, packSize: '1 kg' } : { productId, packSize: '1 kg', quantity: q };
    const rSamp = await fetch(`${baseUrl}/api/sample-requests`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        customerName: 'Qty Test',
        customerEmail: `qty_s_${suffix}@example.com`,
        customerPhone: '9876543210',
        deliveryAddress: 'Mumbai',
        items: [itemSamp],
      }),
    });
    const jSamp = await rSamp.json();
    if (jSamp.sampleRequest?._id) createdSampleIds.push(jSamp.sampleRequest._id);
    sampBadQ.push(rSamp.status);
  }

  // Valid numeric string "2" must work across all 3 endpoints
  const ordStrRes = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'Qty Str Order',
      customerEmail: `qtystr_o_${suffix}@example.com`,
      customerPhone: '9876543210',
      deliveryAddress: 'Mumbai',
      items: [{ productId, quantity: '2' }],
    }),
  });
  const ordStrJson = await ordStrRes.json();
  if (ordStrJson.order?._id) createdOrderIds.push(ordStrJson.order._id);

  const quotStrRes = await fetch(`${baseUrl}/api/quotations`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'Qty Str Quot',
      customerEmail: `qtystr_q_${suffix}@example.com`,
      customerPhone: '9876543210',
      deliveryAddress: 'Mumbai',
      items: [{ productId, quantity: '2' }],
    }),
  });
  const quotStrJson = await quotStrRes.json();
  if (quotStrJson.quotation?._id) createdQuotationIds.push(quotStrJson.quotation._id);

  const sampStrRes = await fetch(`${baseUrl}/api/sample-requests`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'Qty Str Sample',
      customerEmail: `qtystr_s_${suffix}@example.com`,
      customerPhone: '9876543210',
      deliveryAddress: 'Mumbai',
      items: [{ productId, packSize: '1 kg', quantity: '2' }],
    }),
  });
  const sampStrJson = await sampStrRes.json();
  if (sampStrJson.sampleRequest?._id) createdSampleIds.push(sampStrJson.sampleRequest._id);

  results.push({
    test: '2. Order/Quotation/Sample quantity rejects booleans/null/empty/non-int (400) & preserves numeric string "2" (201)',
    actual: `ordBadAll400=${ordBadQ.every((s) => s === 400)}, quotBadAll400=${quotBadQ.every((s) => s === 400)}, sampBadAll400=${sampBadQ.every((s) => s === 400)}, str=[${ordStrRes.status},${quotStrRes.status},${sampStrRes.status}], ordTotal=${ordStrJson.order?.totalAmount}`,
    pass:
      ordBadQ.every((s) => s === 400) &&
      quotBadQ.every((s) => s === 400) &&
      sampBadQ.every((s) => s === 400) &&
      ordStrRes.status === 201 &&
      ordStrJson.order?.items?.[0]?.quantity === 2 &&
      ordStrJson.order?.totalAmount === 110.5 &&
      quotStrRes.status === 201 &&
      quotStrJson.quotation?.items?.[0]?.quantity === 2 &&
      sampStrRes.status === 201 &&
      sampStrJson.sampleRequest?.items?.[0]?.quantity === 2,
  });

  // ==============================================================
  // 3. tracking.trackingUrl strict validation (orderController.js)
  // ==============================================================
  const orderId = ordStrJson.order._id;
  const badTrackingUrls = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'ftp://track.example.com/123',
    'http:track.example.com/123',
    'https://bad host.com/123',
    'https://.',
    'not-a-url',
    `https://track.example.com/${'a'.repeat(TEXT_LIMITS.URL)}`,
  ];
  const badTrackStatuses = [];
  for (const url of badTrackingUrls) {
    const r = await fetch(`${baseUrl}/api/orders/${orderId}/tracking`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ trackingUrl: url }),
    });
    badTrackStatuses.push(r.status);
  }

  // Valid trackingUrl succeeds, and empty string "" still clears trackingUrl
  const goodTrackRes = await fetch(`${baseUrl}/api/orders/${orderId}/tracking`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({
      carrier: 'DHL Express',
      trackingNumber: 'DHL-9988',
      trackingUrl: '  https://track.example.com/DHL-9988  ',
    }),
  });
  const goodTrackJson = await goodTrackRes.json();

  const clearTrackRes = await fetch(`${baseUrl}/api/orders/${orderId}/tracking`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ trackingUrl: '' }),
  });
  const clearTrackJson = await clearTrackRes.json();

  results.push({
    test: '3. orderController trackingUrl enforces strict HTTP/HTTPS format (400 on bad schemes/spaces/malformed) & allows valid/empty clear (200)',
    actual: `badAll400=${badTrackStatuses.every((s) => s === 400)}, valid=${goodTrackRes.status} (${goodTrackJson.tracking?.trackingUrl}), clear=${clearTrackRes.status} ("${clearTrackJson.tracking?.trackingUrl}")`,
    pass:
      badTrackStatuses.every((s) => s === 400) &&
      goodTrackRes.status === 200 &&
      goodTrackJson.tracking?.trackingUrl === 'https://track.example.com/DHL-9988' &&
      clearTrackRes.status === 200 &&
      clearTrackJson.tracking?.trackingUrl === '',
  });

  // ==============================================================
  // 4. Verify original skff database counts untouched
  // ==============================================================
  const skffAfter = await getDbCounts('skff');
  results.push({
    test: '4. Original skff database collection counts remain completely untouched',
    actual: `before=${JSON.stringify(skffBefore)}, after=${JSON.stringify(skffAfter)}`,
    pass:
      skffBefore.users === skffAfter.users &&
      skffBefore.products === skffAfter.products &&
      skffBefore.orders === skffAfter.orders &&
      skffBefore.quotations === skffAfter.quotations &&
      skffBefore.sampleRequests === skffAfter.sampleRequests,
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
  if (mongoose.connection.readyState === 1) {
    if (createdSampleIds.length > 0) await SampleRequest.deleteMany({ _id: { $in: createdSampleIds } });
    if (createdQuotationIds.length > 0) await Quotation.deleteMany({ _id: { $in: createdQuotationIds } });
    if (createdOrderIds.length > 0) await Order.deleteMany({ _id: { $in: createdOrderIds } });
    if (createdProductIds.length > 0) await Product.deleteMany({ _id: { $in: createdProductIds } });
    if (createdUserIds.length > 0) await User.deleteMany({ _id: { $in: createdUserIds } });
  }
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
