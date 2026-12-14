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
  const [users, products, orders] = await Promise.all([
    db.collection('users').countDocuments(),
    db.collection('products').countDocuments(),
    db.collection('orders').countDocuments(),
  ]);
  return { users, products, orders };
}

function makeExactEmail(totalLen, prefix) {
  const domain = '@example.com';
  const fillLen = Math.max(1, totalLen - prefix.length - domain.length);
  return `${prefix}${'a'.repeat(fillLen)}${domain}`;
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
  const adminEmail = `tl_admin_${suffix}@example.com`;
  const adminPass = 'TextLimitAdmin1!';
  const adminUser = await User.create({
    name: 'Text Limit Admin',
    email: adminEmail,
    password: adminPasswordOr(adminPass),
    role: USER_ROLES.ADMIN,
    isActive: true,
  });
  createdUserIds.push(adminUser._id);

  function adminPasswordOr(v) {
    return v;
  }

  const loginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPass }),
  });
  const loginJson = await loginRes.json();
  assert.equal(loginRes.status, 200);
  const adminToken = loginJson.token;
  assert.ok(adminToken);

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminToken}`,
  };

  // ==========================================
  // GROUP 1: USER / AUTH
  // ==========================================
  const maxEmail = makeExactEmail(TEXT_LIMITS.EMAIL, `u_${suffix}_`);
  const regMaxRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      name: 'N'.repeat(TEXT_LIMITS.USER_NAME),
      email: maxEmail,
      username: `u${suffix}${'x'.repeat(TEXT_LIMITS.USERNAME - `u${suffix}`.length)}`,
      password: 'ValidUserPass1!',
      role: USER_ROLES.SALES_EXECUTIVE,
      title: 'T'.repeat(TEXT_LIMITS.USER_TITLE),
      phone: '1'.repeat(TEXT_LIMITS.PHONE),
      department: 'D'.repeat(TEXT_LIMITS.DEPARTMENT),
    }),
  });
  const regMaxJson = await regMaxRes.json();
  if (regMaxJson.user?.id) createdUserIds.push(new mongoose.Types.ObjectId(regMaxJson.user.id));

  const regOverEmail = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      name: 'Valid Name',
      email: makeExactEmail(TEXT_LIMITS.EMAIL + 1, `oe_${suffix}_`),
      password: 'ValidUserPass1!',
      role: USER_ROLES.SALES_EXECUTIVE,
    }),
  });
  const regOverUsername = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      name: 'Valid Name',
      email: `ou_${suffix}@example.com`,
      username: 'u'.repeat(TEXT_LIMITS.USERNAME + 1),
      password: 'ValidUserPass1!',
      role: USER_ROLES.SALES_EXECUTIVE,
    }),
  });
  const regNonStringName = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      name: { bad: 'object' },
      email: `ns_${suffix}@example.com`,
      password: 'ValidUserPass1!',
      role: USER_ROLES.SALES_EXECUTIVE,
    }),
  });

  // Direct schema rejection & legacy-user save compatibility
  let userSchemaOverRejected = false;
  try {
    await User.create({
      name: 'Schema Check',
      email: `ut_${suffix}@example.com`,
      password: 'ValidUserPass1!',
      role: USER_ROLES.SALES_EXECUTIVE,
      department: 'D'.repeat(TEXT_LIMITS.DEPARTMENT + 1),
    });
  } catch (err) {
    userSchemaOverRejected = err.name === 'ValidationError';
  }
  const legacyUserInsert = await User.collection.insertOne({
    name: 'Legacy User',
    email: `leg_u_${suffix}@example.com`,
    password: adminUser.password,
    role: USER_ROLES.SALES_EXECUTIVE,
    title: 'L'.repeat(TEXT_LIMITS.USER_TITLE + 40),
    isActive: true,
    tokenVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  createdUserIds.push(legacyUserInsert.insertedId);
  const loadedLegacyUser = await User.findById(legacyUserInsert.insertedId);
  loadedLegacyUser.tokenVersion = 1;
  await loadedLegacyUser.save();

  results.push({
    test: '1. User/Auth: max-length registration (201), oversized/non-string rejection (400), schema & legacy save',
    actual: `max=${regMaxRes.status}, overEmail=${regOverEmail.status}, overUser=${regOverUsername.status}, objName=${regNonStringName.status}, schemaRej=${userSchemaOverRejected}, legacySave=${loadedLegacyUser.tokenVersion === 1}`,
    pass:
      regMaxRes.status === 201 &&
      regOverEmail.status === 400 &&
      regOverUsername.status === 400 &&
      regNonStringName.status === 400 &&
      userSchemaOverRejected &&
      loadedLegacyUser.tokenVersion === 1,
  });

  // ==========================================
  // GROUP 2: PRODUCT
  // ==========================================
  const exactAppsCsv = Array.from({ length: TEXT_LIMITS.APPLICATIONS_MAX_ITEMS }, (_, i) =>
    i === 0 ? 'A'.repeat(TEXT_LIMITS.APPLICATION_ITEM) : `App${i}`
  ).join(', ');
  const exactPacksCsv = Array.from({ length: TEXT_LIMITS.PACK_SIZES_MAX_ITEMS }, (_, i) =>
    i === 0 ? 'P'.repeat(TEXT_LIMITS.PACK_SIZE) : `${i}kg`
  ).join(', ');
  const exactUrlBase = 'https://cdn.example.com/';
  const exactMaxImageUrl = `${exactUrlBase}${'i'.repeat(TEXT_LIMITS.URL - exactUrlBase.length)}`;

  const prodMaxRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      productName: 'P'.repeat(TEXT_LIMITS.PRODUCT_NAME),
      sku: `SKU-${suffix}`.padEnd(TEXT_LIMITS.SKU, 'X'),
      category: 'Flavours',
      description: 'D'.repeat(TEXT_LIMITS.PRODUCT_DESCRIPTION),
      applications: exactAppsCsv,
      packSizes: exactPacksCsv,
      image: exactMaxImageUrl,
      stockQuantity: 100,
      price: 50,
    }),
  });
  const prodMaxJson = await prodMaxRes.json();
  if (prodMaxJson.product?._id) createdProductIds.push(prodMaxJson.product._id);

  // Omitted optional fields
  const prodOptRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      productName: `Min Prod ${suffix}`,
      sku: `MIN-${suffix}`,
      category: 'Fragrances',
      description: 'Valid short description',
      stockQuantity: 50,
      price: 25,
    }),
  });
  const prodOptJson = await prodOptRes.json();
  if (prodOptJson.product?._id) createdProductIds.push(prodOptJson.product._id);

  // Oversized / non-string product payloads
  let skuCounter = 1;
  const prodInvalidCases = [
    { label: 'overDesc', body: { description: 'D'.repeat(TEXT_LIMITS.PRODUCT_DESCRIPTION + 1) } },
    { label: 'overName', body: { productName: 'N'.repeat(TEXT_LIMITS.PRODUCT_NAME + 1) } },
    { label: 'overSku', body: { sku: `OVER-${suffix}-`.padEnd(TEXT_LIMITS.SKU + 1, 'S') } },
    { label: 'overImg', body: { image: `${exactUrlBase}${'i'.repeat(TEXT_LIMITS.URL - exactUrlBase.length + 1)}` } },
    { label: 'overAppItem', body: { applications: `Valid, ${'A'.repeat(TEXT_LIMITS.APPLICATION_ITEM + 1)}` } },
    {
      label: 'overAppCount',
      body: { applications: Array.from({ length: TEXT_LIMITS.APPLICATIONS_MAX_ITEMS + 1 }, (_, i) => `A${i}`).join(',') },
    },
    { label: 'overPackItem', body: { packSizes: `1kg, ${'P'.repeat(TEXT_LIMITS.PACK_SIZE + 1)}` } },
    {
      label: 'overPackCount',
      body: { packSizes: Array.from({ length: TEXT_LIMITS.PACK_SIZES_MAX_ITEMS + 1 }, (_, i) => `${i}kg`).join(',') },
    },
    { label: 'objDesc', body: { description: { text: 'bad' } } },
    { label: 'objAppItem', body: { applications: [{ name: 'Bakery' }] } },
  ];

  const prodInvalidStatuses = [];
  for (const c of prodInvalidCases) {
    const res = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        productName: `Invalid Prod ${skuCounter}`,
        sku: `INV-${suffix}-${skuCounter++}`,
        category: 'Flavours',
        description: 'Valid description',
        price: 10,
        ...c.body,
      }),
    });
    const j = await res.json();
    if (j.product?._id) createdProductIds.push(j.product._id);
    prodInvalidStatuses.push(`${c.label}=${res.status}`);
  }

  const prodId = prodMaxJson.product._id;
  const prodUpdOverDesc = await fetch(`${baseUrl}/api/products/${prodId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ description: 'D'.repeat(TEXT_LIMITS.PRODUCT_DESCRIPTION + 1) }),
  });

  // Legacy Product compatibility: oversized description in DB, update stock via inventory endpoint
  const legacyProdInsert = await Product.collection.insertOne({
    productName: `Legacy Prod ${suffix}`,
    sku: `LEG-P-${suffix}`,
    category: 'Flavours',
    description: 'L'.repeat(TEXT_LIMITS.PRODUCT_DESCRIPTION + 500),
    applications: [],
    packSizes: [],
    image: '',
    availabilityStatus: 'IN_STOCK',
    stockQuantity: 10,
    price: 40,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  createdProductIds.push(legacyProdInsert.insertedId);
  const invLegacyUpdate = await fetch(`${baseUrl}/api/inventory/${legacyProdInsert.insertedId}`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ stockQuantity: 15 }),
  });

  results.push({
    test: '2. Product: max-length & omitted optional (201), oversized/comma/non-string (400), update (400), legacy inventory save (200)',
    actual: `max=${prodMaxRes.status}, opt=${prodOptRes.status}, invalids=[${prodInvalidStatuses.join(', ')}], updOver=${prodUpdOverDesc.status}, legacyInv=${invLegacyUpdate.status}`,
    pass:
      prodMaxRes.status === 201 &&
      prodMaxJson.product?.applications?.length === TEXT_LIMITS.APPLICATIONS_MAX_ITEMS &&
      prodMaxJson.product?.packSizes?.length === TEXT_LIMITS.PACK_SIZES_MAX_ITEMS &&
      prodOptRes.status === 201 &&
      prodInvalidStatuses.every((s) => s.endsWith('=400')) &&
      prodUpdOverDesc.status === 400 &&
      invLegacyUpdate.status === 200,
  });

  // ==========================================
  // GROUP 3: ORDER + TRACKING + STATUS NOTES
  // ==========================================
  const orderMaxRes = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'C'.repeat(TEXT_LIMITS.CUSTOMER_NAME),
      customerEmail: makeExactEmail(TEXT_LIMITS.EMAIL, `o_${suffix}_`),
      customerPhone: '9'.repeat(TEXT_LIMITS.PHONE),
      deliveryAddress: 'A'.repeat(TEXT_LIMITS.DELIVERY_ADDRESS),
      notes: 'N'.repeat(TEXT_LIMITS.NOTES),
      items: [{ productId: prodId, quantity: 1, packSize: 'K'.repeat(TEXT_LIMITS.PACK_SIZE) }],
    }),
  });
  const orderMaxJson = await orderMaxRes.json();
  if (orderMaxJson.order?._id) createdOrderIds.push(orderMaxJson.order._id);

  // Omitted optional order fields
  const orderOptRes = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'Min Customer',
      customerEmail: `min_o_${suffix}@example.com`,
      customerPhone: '9876543210',
      deliveryAddress: 'Mumbai, India',
      items: [{ productId: prodId, quantity: 1 }],
    }),
  });
  const orderOptJson = await orderOptRes.json();
  if (orderOptJson.order?._id) createdOrderIds.push(orderOptJson.order._id);

  const orderInvalidCases = [
    { label: 'overCustName', body: { customerName: 'C'.repeat(TEXT_LIMITS.CUSTOMER_NAME + 1) } },
    { label: 'overCustEmail', body: { customerEmail: makeExactEmail(TEXT_LIMITS.EMAIL + 1, `oe_${suffix}_`) } },
    { label: 'overCustPhone', body: { customerPhone: '9'.repeat(TEXT_LIMITS.PHONE + 1) } },
    { label: 'overAddr', body: { deliveryAddress: 'A'.repeat(TEXT_LIMITS.DELIVERY_ADDRESS + 1) } },
    { label: 'overNotes', body: { notes: 'N'.repeat(TEXT_LIMITS.NOTES + 1) } },
    {
      label: 'overPack',
      body: { items: [{ productId: prodId, quantity: 1, packSize: 'K'.repeat(TEXT_LIMITS.PACK_SIZE + 1) }] },
    },
    { label: 'arrAddr', body: { deliveryAddress: ['Line 1'] } },
    { label: 'objNotes', body: { notes: { note: 'bad' } } },
  ];
  const orderInvalidStatuses = [];
  for (const c of orderInvalidCases) {
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        customerName: 'Valid Cust',
        customerEmail: `v_o_${suffix}@example.com`,
        customerPhone: '9876543210',
        deliveryAddress: 'Delhi, India',
        items: [{ productId: prodId, quantity: 1 }],
        ...c.body,
      }),
    });
    const j = await res.json();
    if (j.order?._id) createdOrderIds.push(j.order._id);
    orderInvalidStatuses.push(`${c.label}=${res.status}`);
  }

  const orderId = orderMaxJson.order._id;
  // Oversized statusNote on PATCH /status -> must be 400 (not 500!)
  const ordOverStatusNote = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ status: 'CONFIRMED', statusNote: 'S'.repeat(TEXT_LIMITS.STATUS_NOTE + 1) }),
  });
  // Max-length statusNote + max-length tracking on PATCH /status -> 200
  const maxTrackingUrl = `${exactUrlBase}${'t'.repeat(TEXT_LIMITS.URL - exactUrlBase.length)}`;
  const ordValidStatus = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({
      status: 'CONFIRMED',
      statusNote: 'S'.repeat(TEXT_LIMITS.STATUS_NOTE),
      tracking: {
        carrier: 'R'.repeat(TEXT_LIMITS.CARRIER),
        trackingNumber: 'T'.repeat(TEXT_LIMITS.TRACKING_NUMBER),
        trackingUrl: maxTrackingUrl,
      },
    }),
  });
  // Oversized & non-string tracking fields -> 400
  const trkOverCarrier = await fetch(`${baseUrl}/api/orders/${orderId}/tracking`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ carrier: 'R'.repeat(TEXT_LIMITS.CARRIER + 1) }),
  });
  const trkOverNum = await fetch(`${baseUrl}/api/orders/${orderId}/tracking`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ trackingNumber: 'T'.repeat(TEXT_LIMITS.TRACKING_NUMBER + 1) }),
  });
  const trkOverUrl = await fetch(`${baseUrl}/api/orders/${orderId}/tracking`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({
      trackingUrl: `${exactUrlBase}${'t'.repeat(TEXT_LIMITS.URL - exactUrlBase.length + 1)}`,
    }),
  });
  const trkObjCarrier = await fetch(`${baseUrl}/api/orders/${orderId}/tracking`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ carrier: { bad: 1 } }),
  });

  // Legacy Order compatibility: oversized deliveryAddress in DB, status transition works -> 200
  const legacyOrderInsert = await Order.collection.insertOne({
    orderNumber: `ORD-LEG-${suffix}`,
    customerName: 'Legacy Order Customer',
    customerEmail: `leg_ord_${suffix}@example.com`,
    customerPhone: '9876543210',
    deliveryAddress: 'L'.repeat(TEXT_LIMITS.DELIVERY_ADDRESS + 200),
    items: [
      {
        product: new mongoose.Types.ObjectId(prodOptJson.product._id),
        productName: prodOptJson.product.productName,
        sku: prodOptJson.product.sku,
        packSize: '',
        quantity: 1,
        unitPrice: 25,
        lineTotal: 25,
      },
    ],
    subtotal: 25,
    totalAmount: 25,
    status: 'PENDING',
    stockDeducted: false,
    stockRestored: false,
    notes: '',
    createdBy: adminUser._id,
    createdByRole: USER_ROLES.ADMIN,
    statusHistory: [],
    tracking: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  createdOrderIds.push(legacyOrderInsert.insertedId);
  const ordLegacyTransition = await fetch(`${baseUrl}/api/orders/${legacyOrderInsert.insertedId}/status`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ status: 'CONFIRMED', statusNote: 'Legacy safe transition' }),
  });

  results.push({
    test: '3. Order: max-length & omitted optional (201), oversized/non-string (400), statusNote & tracking limits (400/200), legacy save (200)',
    actual: `max=${orderMaxRes.status}, opt=${orderOptRes.status}, invalids=[${orderInvalidStatuses.join(', ')}], overStatusNote=${ordOverStatusNote.status}, validStatus=${ordValidStatus.status}, trk=[${trkOverCarrier.status},${trkOverNum.status},${trkOverUrl.status},${trkObjCarrier.status}], legacyOrd=${ordLegacyTransition.status}`,
    pass:
      orderMaxRes.status === 201 &&
      orderOptRes.status === 201 &&
      orderInvalidStatuses.every((s) => s.endsWith('=400')) &&
      ordOverStatusNote.status === 400 &&
      ordValidStatus.status === 200 &&
      trkOverCarrier.status === 400 &&
      trkOverNum.status === 400 &&
      trkOverUrl.status === 400 &&
      trkObjCarrier.status === 400 &&
      ordLegacyTransition.status === 200,
  });

  // ==========================================
  // GROUP 4: QUOTATION
  // ==========================================
  const quotMaxRes = await fetch(`${baseUrl}/api/quotations`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'Q'.repeat(TEXT_LIMITS.CUSTOMER_NAME),
      customerEmail: makeExactEmail(TEXT_LIMITS.EMAIL, `q_${suffix}_`),
      customerPhone: '8'.repeat(TEXT_LIMITS.PHONE),
      companyName: 'B'.repeat(TEXT_LIMITS.COMPANY_NAME),
      deliveryAddress: 'A'.repeat(TEXT_LIMITS.DELIVERY_ADDRESS),
      notes: 'N'.repeat(TEXT_LIMITS.NOTES),
      items: [{ productId: prodId, quantity: 5, packSize: 'K'.repeat(TEXT_LIMITS.PACK_SIZE) }],
    }),
  });
  const quotMaxJson = await quotMaxRes.json();
  if (quotMaxJson.quotation?._id) createdQuotationIds.push(quotMaxJson.quotation._id);

  const quotOptRes = await fetch(`${baseUrl}/api/quotations`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'Min RFQ Cust',
      customerEmail: `min_q_${suffix}@example.com`,
      customerPhone: '9876543210',
      deliveryAddress: 'Chennai',
      items: [{ productId: prodId, quantity: 2 }],
    }),
  });
  const quotOptJson = await quotOptRes.json();
  if (quotOptJson.quotation?._id) createdQuotationIds.push(quotOptJson.quotation._id);

  const quotInvalidCases = [
    { label: 'overComp', body: { companyName: 'B'.repeat(TEXT_LIMITS.COMPANY_NAME + 1) } },
    { label: 'overAddr', body: { deliveryAddress: 'A'.repeat(TEXT_LIMITS.DELIVERY_ADDRESS + 1) } },
    { label: 'overNotes', body: { notes: 'N'.repeat(TEXT_LIMITS.NOTES + 1) } },
    {
      label: 'overPack',
      body: { items: [{ productId: prodId, quantity: 2, packSize: 'K'.repeat(TEXT_LIMITS.PACK_SIZE + 1) }] },
    },
    { label: 'objComp', body: { companyName: { bad: true } } },
  ];
  const quotInvalidStatuses = [];
  for (const c of quotInvalidCases) {
    const res = await fetch(`${baseUrl}/api/quotations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        customerName: 'Valid RFQ Cust',
        customerEmail: `v_q_${suffix}@example.com`,
        customerPhone: '9876543210',
        deliveryAddress: 'Pune',
        items: [{ productId: prodId, quantity: 2 }],
        ...c.body,
      }),
    });
    const j = await res.json();
    if (j.quotation?._id) createdQuotationIds.push(j.quotation._id);
    quotInvalidStatuses.push(`${c.label}=${res.status}`);
  }

  const quotId = quotMaxJson.quotation._id;
  const quotPutOverAdmin = await fetch(`${baseUrl}/api/quotations/${quotId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ adminNotes: 'A'.repeat(TEXT_LIMITS.NOTES + 1) }),
  });
  const quotPutMaxAdmin = await fetch(`${baseUrl}/api/quotations/${quotId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ adminNotes: 'A'.repeat(TEXT_LIMITS.NOTES) }),
  });
  const quotStatusOverAdmin = await fetch(`${baseUrl}/api/quotations/${quotId}/status`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ status: 'UNDER_REVIEW', adminNotes: 'A'.repeat(TEXT_LIMITS.NOTES + 1) }),
  });

  results.push({
    test: '4. Quotation: max-length & omitted optional (201), oversized/non-string (400), adminNotes on PUT & PATCH /status (400/200)',
    actual: `max=${quotMaxRes.status}, opt=${quotOptRes.status}, invalids=[${quotInvalidStatuses.join(', ')}], putOver=${quotPutOverAdmin.status}, putMax=${quotPutMaxAdmin.status}, statusOver=${quotStatusOverAdmin.status}`,
    pass:
      quotMaxRes.status === 201 &&
      quotOptRes.status === 201 &&
      quotInvalidStatuses.every((s) => s.endsWith('=400')) &&
      quotPutOverAdmin.status === 400 &&
      quotPutMaxAdmin.status === 200 &&
      quotStatusOverAdmin.status === 400,
  });

  // ==========================================
  // GROUP 5: SAMPLE REQUEST
  // ==========================================
  const sampleMaxRes = await fetch(`${baseUrl}/api/sample-requests`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'S'.repeat(TEXT_LIMITS.CUSTOMER_NAME),
      customerEmail: makeExactEmail(TEXT_LIMITS.EMAIL, `s_${suffix}_`),
      customerPhone: '7'.repeat(TEXT_LIMITS.PHONE),
      companyName: 'C'.repeat(TEXT_LIMITS.COMPANY_NAME),
      deliveryAddress: 'A'.repeat(TEXT_LIMITS.DELIVERY_ADDRESS),
      requestNotes: 'R'.repeat(TEXT_LIMITS.NOTES),
      items: [
        {
          productId: prodId,
          quantity: 1,
          packSize: 'K'.repeat(TEXT_LIMITS.PACK_SIZE),
          notes: 'I'.repeat(TEXT_LIMITS.ITEM_NOTES),
        },
      ],
    }),
  });
  const sampleMaxJson = await sampleMaxRes.json();
  if (sampleMaxJson.sampleRequest?._id) createdSampleIds.push(sampleMaxJson.sampleRequest._id);

  const sampleOptRes = await fetch(`${baseUrl}/api/sample-requests`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      customerName: 'Min Sample Cust',
      customerEmail: `min_s_${suffix}@example.com`,
      customerPhone: '9876543210',
      deliveryAddress: 'Bengaluru',
      items: [{ productId: prodId, quantity: 1, packSize: '50 ml' }],
    }),
  });
  const sampleOptJson = await sampleOptRes.json();
  if (sampleOptJson.sampleRequest?._id) createdSampleIds.push(sampleOptJson.sampleRequest._id);

  const sampleInvalidCases = [
    { label: 'overComp', body: { companyName: 'C'.repeat(TEXT_LIMITS.COMPANY_NAME + 1) } },
    { label: 'overAddr', body: { deliveryAddress: 'A'.repeat(TEXT_LIMITS.DELIVERY_ADDRESS + 1) } },
    { label: 'overReqNotes', body: { requestNotes: 'R'.repeat(TEXT_LIMITS.NOTES + 1) } },
    {
      label: 'overPack',
      body: { items: [{ productId: prodId, quantity: 1, packSize: 'K'.repeat(TEXT_LIMITS.PACK_SIZE + 1) }] },
    },
    {
      label: 'overItemNotes',
      body: {
        items: [
          {
            productId: prodId,
            quantity: 1,
            packSize: '50 ml',
            notes: 'I'.repeat(TEXT_LIMITS.ITEM_NOTES + 1),
          },
        ],
      },
    },
    { label: 'arrReqNotes', body: { requestNotes: ['note1'] } },
  ];
  const sampleInvalidStatuses = [];
  for (const c of sampleInvalidCases) {
    const res = await fetch(`${baseUrl}/api/sample-requests`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        customerName: 'Valid Sample Cust',
        customerEmail: `v_s_${suffix}@example.com`,
        customerPhone: '9876543210',
        deliveryAddress: 'Hyderabad',
        items: [{ productId: prodId, quantity: 1, packSize: '50 ml' }],
        ...c.body,
      }),
    });
    const j = await res.json();
    if (j.sampleRequest?._id) createdSampleIds.push(j.sampleRequest._id);
    sampleInvalidStatuses.push(`${c.label}=${res.status}`);
  }

  const sampleId = sampleMaxJson.sampleRequest._id;
  const samplePutOverAdmin = await fetch(`${baseUrl}/api/sample-requests/${sampleId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ adminNotes: 'A'.repeat(TEXT_LIMITS.NOTES + 1) }),
  });
  const samplePutMaxAdmin = await fetch(`${baseUrl}/api/sample-requests/${sampleId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ adminNotes: 'A'.repeat(TEXT_LIMITS.NOTES) }),
  });
  const sampleStatusOverAdmin = await fetch(`${baseUrl}/api/sample-requests/${sampleId}/status`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ status: 'UNDER_REVIEW', adminNotes: 'A'.repeat(TEXT_LIMITS.NOTES + 1) }),
  });

  results.push({
    test: '5. SampleRequest: max-length & omitted optional (201), oversized/non-string (400), adminNotes on PUT & PATCH /status (400/200)',
    actual: `max=${sampleMaxRes.status}, opt=${sampleOptRes.status}, invalids=[${sampleInvalidStatuses.join(', ')}], putOver=${samplePutOverAdmin.status}, putMax=${samplePutMaxAdmin.status}, statusOver=${sampleStatusOverAdmin.status}`,
    pass:
      sampleMaxRes.status === 201 &&
      sampleOptRes.status === 201 &&
      sampleInvalidStatuses.every((s) => s.endsWith('=400')) &&
      samplePutOverAdmin.status === 400 &&
      samplePutMaxAdmin.status === 200 &&
      sampleStatusOverAdmin.status === 400,
  });

  // ==========================================
  // GROUP 6: DB ISOLATION
  // ==========================================
  const skffAfter = await getDbCounts('skff');
  results.push({
    test: '6. Existing skff database counts remain completely untouched',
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
  if (mongoose.connection.readyState === 1) {
    if (createdSampleIds.length > 0) await SampleRequest.deleteMany({ _id: { $in: createdSampleIds } });
    if (createdQuotationIds.length > 0) await Quotation.deleteMany({ _id: { $in: createdQuotationIds } });
    if (createdOrderIds.length > 0) await Order.deleteMany({ _id: { $in: createdOrderIds } });
    if (createdProductIds.length > 0) await Product.deleteMany({ _id: { $in: createdProductIds } });
    if (createdUserIds.length > 0) await User.deleteMany({ _id: { $in: createdUserIds } });
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
