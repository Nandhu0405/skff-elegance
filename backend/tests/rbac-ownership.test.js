import dns from 'dns';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import express from 'express';
import mongoose from 'mongoose';

import authRoutes from '../src/routes/authRoutes.js';
import productRoutes from '../src/routes/productRoutes.js';
import inventoryRoutes from '../src/routes/inventoryRoutes.js';
import orderRoutes from '../src/routes/orderRoutes.js';
import quotationRoutes from '../src/routes/quotationRoutes.js';
import sampleRequestRoutes from '../src/routes/sampleRequestRoutes.js';
import wishlistRoutes from '../src/routes/wishlistRoutes.js';

import User from '../src/models/User.js';
import Product from '../src/models/Product.js';
import Order from '../src/models/Order.js';
import Quotation from '../src/models/Quotation.js';
import SampleRequest from '../src/models/SampleRequest.js';
import Wishlist from '../src/models/Wishlist.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Suppress dotenv console output while loading .env
dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const TEST_DB_NAME = 'skff_rbac_test';
const runTag = `rbac_${Date.now()}`;

const createdIds = {
  users: [],
  products: [],
  orders: [],
  quotations: [],
  sampleRequests: [],
  wishlists: [],
};

const results = [];

function recordResult(name, endpoint, expected, actual, passed, securityNote = 'None') {
  results.push({
    name,
    endpoint,
    expected,
    actual,
    status: passed ? 'PASS' : 'FAIL',
    securityNote,
  });
}

async function connectTestDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not configured in backend/.env');
  }
  try {
    await mongoose.connect(uri, { dbName: TEST_DB_NAME });
  } catch (err) {
    const isSrvRefused = uri.startsWith('mongodb+srv://') && err.message.includes('querySrv ECONNREFUSED');
    const dnsServers = dns.getServers();
    const onlyLoopback = dnsServers.length > 0 && dnsServers.every((s) => s === '127.0.0.1' || s === '::1');
    if (isSrvRefused && onlyLoopback) {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      await mongoose.connect(uri, { dbName: TEST_DB_NAME });
    } else {
      throw err;
    }
  }
}

async function apiCall(baseUrl, method, routePath, token = null, body = null) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function getDbCounts(dbName) {
  const db = mongoose.connection.client.db(dbName);
  const [users, products, orders, quotations, sampleRequests, wishlists] = await Promise.all([
    db.collection('users').countDocuments(),
    db.collection('products').countDocuments(),
    db.collection('orders').countDocuments(),
    db.collection('quotations').countDocuments(),
    db.collection('samplerequests').countDocuments(),
    db.collection('wishlists').countDocuments(),
  ]);
  return { users, products, orders, quotations, sampleRequests, wishlists };
}

async function runTests() {
  let server = null;
  try {
    await connectTestDb();
    if (mongoose.connection.name !== TEST_DB_NAME) {
      throw new Error(`Unexpected test database: ${mongoose.connection.name}`);
    }
    const skffBefore = await getDbCounts('skff');

    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api/products', productRoutes);
    app.use('/api/inventory', inventoryRoutes);
    app.use('/api/orders', orderRoutes);
    app.use('/api/quotations', quotationRoutes);
    app.use('/api/sample-requests', sampleRequestRoutes);
    app.use('/api/wishlist', wishlistRoutes);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });

    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // Isolated test credentials (ephemeral, deleted in cleanup)
    const testPass = `Tst#${Date.now()}!aB`;
    const adminCreds = {
      name: 'RBAC Test Admin',
      email: `${runTag}_admin@skff-test.local`,
      username: `${runTag}_admin`,
      password: testPass,
      role: 'ADMIN',
    };
    const execACreds = {
      name: 'RBAC Sales Exec A',
      email: `${runTag}_exec_a@skff-test.local`,
      username: `${runTag}_exec_a`,
      password: testPass,
      role: 'SALES_EXECUTIVE',
    };
    const execBCreds = {
      name: 'RBAC Sales Exec B',
      email: `${runTag}_exec_b@skff-test.local`,
      username: `${runTag}_exec_b`,
      password: testPass,
      role: 'SALES_EXECUTIVE',
    };

    // Seed isolated Admin user directly in test DB, obtain Admin token, then register Sales Executives
    const seededAdmin = await User.create(adminCreds);
    createdIds.users.push(seededAdmin._id.toString());

    const loginAdmin = await apiCall(baseUrl, 'POST', '/api/auth/admin/login', null, {
      identifier: adminCreds.email,
      password: testPass,
    });
    const adminToken = loginAdmin.data?.token;
    if (!adminToken) {
      throw new Error(`Failed to obtain Admin test token via login endpoint (status=${loginAdmin.status}).`);
    }

    const regA = await apiCall(baseUrl, 'POST', '/api/auth/register', adminToken, execACreds);
    if (regA.data?.user?.id) createdIds.users.push(regA.data.user.id);
    if (regA.status !== 201 || regA.data?.success !== true) {
      throw new Error(`Failed to register Sales Executive A (status=${regA.status}).`);
    }

    const regB = await apiCall(baseUrl, 'POST', '/api/auth/register', adminToken, execBCreds);
    if (regB.data?.user?.id) createdIds.users.push(regB.data.user.id);
    if (regB.status !== 201 || regB.data?.success !== true) {
      throw new Error(`Failed to register Sales Executive B (status=${regB.status}).`);
    }

    const loginA = await apiCall(baseUrl, 'POST', '/api/auth/sales-executive/login', null, {
      identifier: execACreds.email,
      password: testPass,
    });
    const loginB = await apiCall(baseUrl, 'POST', '/api/auth/sales-executive/login', null, {
      identifier: execBCreds.email,
      password: testPass,
    });

    const tokenA = loginA.data?.token;
    const tokenB = loginB.data?.token;

    if (!tokenA || !tokenB) {
      throw new Error('Failed to obtain Sales Executive test tokens via login endpoints.');
    }

    // Create isolated test product & stock via existing Admin endpoints
    const prodRes = await apiCall(baseUrl, 'POST', '/api/products', adminToken, {
      productName: `RBAC Test Vanilla ${runTag}`,
      sku: `RBAC-${Date.now()}`,
      category: 'Flavours',
      description: 'Isolated test product for RBAC verification.',
      packSizes: ['100 ml Bottle', '1 kg Bottle'],
      availabilityStatus: 'IN_STOCK',
      stockQuantity: 50,
      price: 500,
    });
    const productId = prodRes.data?.product?.id || prodRes.data?.product?._id;
    if (!productId) throw new Error('Failed to create isolated test product.');
    createdIds.products.push(productId);

    await apiCall(baseUrl, 'PUT', `/api/inventory/${productId}`, adminToken, {
      availabilityStatus: 'IN_STOCK',
      stockQuantity: 50,
    });

    // =========================================================================
    // TEST 1: SALES EXECUTIVE SAMPLE REQUEST RBAC
    // =========================================================================

    // 1.1 Sales Executive A creates a sample request
    const srARes = await apiCall(baseUrl, 'POST', '/api/sample-requests', tokenA, {
      customerName: 'Test Client A',
      customerEmail: 'client-a@skff-test.local',
      customerPhone: '+91 90000 00001',
      companyName: 'Alpha Labs',
      deliveryAddress: 'Mumbai 400001',
      requestNotes: 'RBAC test sample A',
      items: [{ productId, packSize: '100 ml Bottle', quantity: 2 }],
    });
    const srAId = srARes.data?.sampleRequest?.id || srARes.data?.sampleRequest?._id;
    if (srAId) createdIds.sampleRequests.push(srAId);
    recordResult(
      '1.1 Sales Executive creates sample request',
      'POST /api/sample-requests',
      '201 Created, status=NEW',
      `${srARes.status}, status=${srARes.data?.sampleRequest?.status}`,
      srARes.status === 201 &&
        srARes.data?.success === true &&
        srARes.data?.sampleRequest?.status === 'NEW'
    );

    // 1.2 Sales Executive A views own sample requests
    const srListA = await apiCall(baseUrl, 'GET', '/api/sample-requests', tokenA);
    const srGetA = await apiCall(baseUrl, 'GET', `/api/sample-requests/${srAId}`, tokenA);
    const seesOwnSr =
      srListA.status === 200 &&
      Array.isArray(srListA.data?.sampleRequests) &&
      srListA.data.sampleRequests.some((s) => (s.id || s._id) === srAId) &&
      srGetA.status === 200 &&
      (srGetA.data?.sampleRequest?.id || srGetA.data?.sampleRequest?._id) === srAId;
    recordResult(
      '1.2 Sales Executive views own sample requests',
      'GET /api/sample-requests & GET /api/sample-requests/:id',
      '200 OK with own request',
      `list=${srListA.status}, single=${srGetA.status}`,
      seesOwnSr
    );

    // 1.3 Sales Executive A cannot update sample request via admin-only PUT
    const srPutA = await apiCall(baseUrl, 'PUT', `/api/sample-requests/${srAId}`, tokenA, {
      adminNotes: 'Unauthorized edit attempt',
    });
    recordResult(
      '1.3 Sales Executive blocked from admin-only sample update',
      `PUT /api/sample-requests/${srAId}`,
      '403 Forbidden',
      `${srPutA.status} (${srPutA.data?.message || ''})`,
      srPutA.status === 403 && srPutA.data?.success === false
    );

    // 1.4 Sales Executive A cannot change sample request status via admin-only PATCH
    const srStatusA = await apiCall(baseUrl, 'PATCH', `/api/sample-requests/${srAId}/status`, tokenA, {
      status: 'APPROVED',
    });
    recordResult(
      '1.4 Sales Executive blocked from admin-only sample status change',
      `PATCH /api/sample-requests/${srAId}/status`,
      '403 Forbidden',
      `${srStatusA.status} (${srStatusA.data?.message || ''})`,
      srStatusA.status === 403 && srStatusA.data?.success === false
    );

    // 1.5 Sales Executive A cancels own eligible sample request
    const srCancelA = await apiCall(baseUrl, 'PATCH', `/api/sample-requests/${srAId}/cancel`, tokenA);
    recordResult(
      '1.5 Sales Executive cancels own eligible sample request',
      `PATCH /api/sample-requests/${srAId}/cancel`,
      '200 OK, status=CANCELLED',
      `${srCancelA.status}, status=${srCancelA.data?.sampleRequest?.status}`,
      srCancelA.status === 200 && srCancelA.data?.sampleRequest?.status === 'CANCELLED'
    );

    // Create Sales Executive B's fixtures for cross-user tests
    const srBRes = await apiCall(baseUrl, 'POST', '/api/sample-requests', tokenB, {
      customerName: 'Test Client B',
      customerEmail: 'client-b@skff-test.local',
      customerPhone: '+91 90000 00002',
      companyName: 'Beta Labs',
      deliveryAddress: 'Mumbai 400002',
      items: [{ productId, packSize: '100 ml Bottle', quantity: 1 }],
    });
    const srBId = srBRes.data?.sampleRequest?.id || srBRes.data?.sampleRequest?._id;
    if (srBId) createdIds.sampleRequests.push(srBId);

    const ordBRes = await apiCall(baseUrl, 'POST', '/api/orders', tokenB, {
      customerName: 'Order Client B',
      customerEmail: 'order-b@skff-test.local',
      customerPhone: '+91 90000 00003',
      deliveryAddress: 'Delhi 110001',
      items: [{ productId, packSize: '1 kg Bottle', quantity: 2, unitPrice: 500 }],
    });
    const ordBId = ordBRes.data?.order?.id || ordBRes.data?.order?._id;
    if (ordBId) createdIds.orders.push(ordBId);

    const qtBRes = await apiCall(baseUrl, 'POST', '/api/quotations', tokenB, {
      customerName: 'Quote Client B',
      customerEmail: 'quote-b@skff-test.local',
      customerPhone: '+91 90000 00004',
      companyName: 'Beta Corp',
      deliveryAddress: 'Pune 411001',
      items: [{ productId, packSize: '1 kg Bottle', quantity: 10 }],
    });
    const qtBId = qtBRes.data?.quotation?.id || qtBRes.data?.quotation?._id;
    if (qtBId) createdIds.quotations.push(qtBId);

    // 1.6 & 2.3 Sales Executive A cannot access Sales Executive B's sample request
    const srAViewB = await apiCall(baseUrl, 'GET', `/api/sample-requests/${srBId}`, tokenA);
    const srAListCheck = await apiCall(baseUrl, 'GET', '/api/sample-requests', tokenA);
    const srListLeaksB = (srAListCheck.data?.sampleRequests || []).some((s) => (s.id || s._id) === srBId);
    recordResult(
      '1.6 / 2.3 Sales Exec A cannot view Sales Exec B sample request',
      `GET /api/sample-requests/${srBId}`,
      '403 Forbidden (and absent from A list)',
      `single=${srAViewB.status}, leakedInList=${srListLeaksB}`,
      srAViewB.status === 403 && !srListLeaksB
    );

    // =========================================================================
    // TEST 2: CROSS-USER OWNERSHIP ISOLATION
    // =========================================================================

    // 2.1 Sales Executive A cannot view Sales Executive B's orders
    const ordAViewB = await apiCall(baseUrl, 'GET', `/api/orders/${ordBId}`, tokenA);
    const ordATrackB = await apiCall(baseUrl, 'GET', `/api/orders/${ordBId}/tracking`, tokenA);
    const ordAListCheck = await apiCall(baseUrl, 'GET', '/api/orders', tokenA);
    const ordListLeaksB = (ordAListCheck.data?.orders || []).some((o) => (o.id || o._id) === ordBId);
    recordResult(
      '2.1 Sales Exec A cannot view Sales Exec B orders',
      `GET /api/orders/${ordBId} & /tracking`,
      '403 Forbidden (and absent from A list)',
      `order=${ordAViewB.status}, tracking=${ordATrackB.status}, leakedInList=${ordListLeaksB}`,
      ordAViewB.status === 403 && ordATrackB.status === 403 && !ordListLeaksB
    );

    // 2.2 Sales Executive A cannot view Sales Executive B's quotations
    const qtAViewB = await apiCall(baseUrl, 'GET', `/api/quotations/${qtBId}`, tokenA);
    const qtAListCheck = await apiCall(baseUrl, 'GET', '/api/quotations', tokenA);
    const qtListLeaksB = (qtAListCheck.data?.quotations || []).some((q) => (q.id || q._id) === qtBId);
    recordResult(
      '2.2 Sales Exec A cannot view Sales Exec B quotations',
      `GET /api/quotations/${qtBId}`,
      '403 Forbidden (and absent from A list)',
      `single=${qtAViewB.status}, leakedInList=${qtListLeaksB}`,
      qtAViewB.status === 403 && !qtListLeaksB
    );

    // 2.4 Sales Executive A cannot modify Sales Executive B's records
    const modSrB = await apiCall(baseUrl, 'PATCH', `/api/sample-requests/${srBId}/cancel`, tokenA);
    const modQtB = await apiCall(baseUrl, 'PATCH', `/api/quotations/${qtBId}/status`, tokenA, {
      status: 'ACCEPTED',
    });
    const modOrdB = await apiCall(baseUrl, 'PUT', `/api/orders/${ordBId}`, tokenA, {
      notes: 'Tamper attempt',
    });
    recordResult(
      '2.4 Sales Exec A cannot modify Sales Exec B records',
      'PATCH sample/cancel, PATCH quotation/status, PUT order',
      '403 Forbidden on all three',
      `sample=${modSrB.status}, quotation=${modQtB.status}, order=${modOrdB.status}`,
      modSrB.status === 403 && modQtB.status === 403 && modOrdB.status === 403
    );

    // 2.5 Admin can access records across users according to existing rules
    const admOrdList = await apiCall(baseUrl, 'GET', '/api/orders', adminToken);
    const admQtStatus = await apiCall(baseUrl, 'PATCH', `/api/quotations/${qtBId}/status`, adminToken, {
      status: 'UNDER_REVIEW',
    });
    const admSrStatus = await apiCall(baseUrl, 'PATCH', `/api/sample-requests/${srBId}/status`, adminToken, {
      status: 'UNDER_REVIEW',
    });
    const adminSeesBOrder = (admOrdList.data?.orders || []).some((o) => (o.id || o._id) === ordBId);
    recordResult(
      '2.5 Admin can access & manage records across users',
      'GET /api/orders, PATCH quotation/status, PATCH sample/status',
      '200 OK on all three',
      `orders=${admOrdList.status} (seesB=${adminSeesBOrder}), quote=${admQtStatus.status}, sample=${admSrStatus.status}`,
      admOrdList.status === 200 &&
        adminSeesBOrder &&
        admQtStatus.status === 200 &&
        admSrStatus.status === 200
    );

    // 2.6 Wishlist isolation (B adds product; A cannot see or delete B's wishlist item)
    const wishAddB = await apiCall(baseUrl, 'POST', '/api/wishlist', tokenB, { productId });
    if (wishAddB.data?.wishlist?.id || wishAddB.data?.wishlist?._id) {
      createdIds.wishlists.push(wishAddB.data.wishlist.id || wishAddB.data.wishlist._id);
    }
    const wishGetA = await apiCall(baseUrl, 'GET', '/api/wishlist', tokenA);
    const wishDelA = await apiCall(baseUrl, 'DELETE', `/api/wishlist/${productId}`, tokenA);
    const wishGetB = await apiCall(baseUrl, 'GET', '/api/wishlist', tokenB);
    const isolatedWishlist =
      wishAddB.status === 201 &&
      wishGetA.status === 200 &&
      wishGetA.data?.count === 0 &&
      wishDelA.status === 404 &&
      wishGetB.status === 200 &&
      wishGetB.data?.count === 1;
    recordResult(
      '2.6 Wishlist isolation across users',
      'POST/GET/DELETE /api/wishlist',
      'A sees 0 items and gets 404 deleting B item; B retains 1 item',
      `addB=${wishAddB.status}, getA=${wishGetA.status}(count=${wishGetA.data?.count}), delA=${wishDelA.status}, getB=${wishGetB.status}(count=${wishGetB.data?.count})`,
      isolatedWishlist
    );

    const skffAfter = await getDbCounts('skff');
    const skffUnchanged =
      skffBefore.users === skffAfter.users &&
      skffBefore.products === skffAfter.products &&
      skffBefore.orders === skffAfter.orders &&
      skffBefore.quotations === skffAfter.quotations &&
      skffBefore.sampleRequests === skffAfter.sampleRequests &&
      skffBefore.wishlists === skffAfter.wishlists;

    console.log(JSON.stringify({ testDb: TEST_DB_NAME, skffBefore, skffAfter, skffUnchanged, createdIds, results }, null, 2));
    const allPassed = results.every((r) => r.status === 'PASS') && skffUnchanged;
    if (!allPassed) {
      process.exitCode = 1;
    }
    console.log(allPassed ? 'ALL_RBAC_TESTS_COMPLETED' : 'RBAC_TESTS_BLOCKED');
  } catch (error) {
    console.error('RBAC test runner error:', error.message);
    console.log(JSON.stringify({ testDb: TEST_DB_NAME, createdIds, results }, null, 2));
    console.log('RBAC_TESTS_BLOCKED');
    process.exitCode = 1;
  } finally {
    try {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === TEST_DB_NAME) {
        if (createdIds.wishlists.length) {
          await Wishlist.deleteMany({ _id: { $in: createdIds.wishlists } });
        }
        if (createdIds.sampleRequests.length) {
          await SampleRequest.deleteMany({ _id: { $in: createdIds.sampleRequests } });
        }
        if (createdIds.quotations.length) {
          await Quotation.deleteMany({ _id: { $in: createdIds.quotations } });
        }
        if (createdIds.orders.length) {
          await Order.deleteMany({ _id: { $in: createdIds.orders } });
        }
        if (createdIds.products.length) {
          await Product.deleteMany({ _id: { $in: createdIds.products } });
        }
        if (createdIds.users.length) {
          await User.deleteMany({ _id: { $in: createdIds.users } });
        }
      }
    } catch (cleanupErr) {
      console.error('Cleanup warning:', cleanupErr.message);
    }

    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

runTests();
