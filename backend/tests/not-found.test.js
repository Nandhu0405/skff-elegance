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

let server = null;
const results = [];

try {
  await connectTestDb();
  assert.equal(mongoose.connection.readyState, 1);
  assert.equal(mongoose.connection.name, TEST_DB);
  console.log(`ATLAS_CONNECTIVITY_OK (host: ${mongoose.connection.host}, db: ${mongoose.connection.name})`);

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 1. Existing /api/health returns 200 with database connected + Helmet/CORS headers
  const healthRes = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'http://localhost:5173' },
  });
  const healthJson = await healthRes.json();
  results.push({
    test: '1. Existing GET /api/health returns 200',
    actual: `status=${healthRes.status}, db=${healthJson.database}, helmet=${healthRes.headers.get('x-content-type-options')}`,
    pass:
      healthRes.status === 200 &&
      healthJson.status === 'ok' &&
      healthJson.database === 'connected' &&
      healthRes.headers.get('x-content-type-options') === 'nosniff',
  });

  // 2. Unknown GET API route -> 404 JSON
  const unknownGetApi = await fetch(`${baseUrl}/api/non-existent-route`);
  const unknownGetApiJson = await unknownGetApi.json();
  results.push({
    test: '2. Unknown GET API route returns 404 JSON',
    actual: `status=${unknownGetApi.status}, ct=${unknownGetApi.headers.get('content-type')}, body=${JSON.stringify(unknownGetApiJson)}`,
    pass:
      unknownGetApi.status === 404 &&
      unknownGetApi.headers.get('content-type')?.includes('application/json') &&
      unknownGetApiJson.success === false &&
      unknownGetApiJson.message === 'Route not found',
  });

  // 3. Unknown POST API route -> 404 JSON
  const unknownPostApi = await fetch(`${baseUrl}/api/non-existent-route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ test: true }),
  });
  const unknownPostApiJson = await unknownPostApi.json();
  results.push({
    test: '3. Unknown POST API route returns 404 JSON',
    actual: `status=${unknownPostApi.status}, body=${JSON.stringify(unknownPostApiJson)}`,
    pass:
      unknownPostApi.status === 404 &&
      unknownPostApi.headers.get('content-type')?.includes('application/json') &&
      unknownPostApiJson.success === false &&
      unknownPostApiJson.message === 'Route not found',
  });

  // 4. Unknown non-API route -> 404 JSON
  const unknownNonApi = await fetch(`${baseUrl}/non-existent-page`);
  const unknownNonApiJson = await unknownNonApi.json();
  results.push({
    test: '4. Unknown non-API route returns 404 JSON',
    actual: `status=${unknownNonApi.status}, body=${JSON.stringify(unknownNonApiJson)}`,
    pass:
      unknownNonApi.status === 404 &&
      unknownNonApi.headers.get('content-type')?.includes('application/json') &&
      unknownNonApiJson.success === false &&
      unknownNonApiJson.message === 'Route not found',
  });

  // 5. Existing protected route still hits auth middleware (401) and malformed JSON hits error handler (400)
  const existingProtected = await fetch(`${baseUrl}/api/products`);
  const badJson = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{invalid-json',
  });
  results.push({
    test: '5. Existing routes & global error handler preserved',
    actual: `products=${existingProtected.status}, badJson=${badJson.status}`,
    pass: existingProtected.status === 401 && badJson.status === 400,
  });

  console.log(JSON.stringify({ testDb: TEST_DB, results }, null, 2));
  assert.equal(results.every((r) => r.pass), true);
  console.log('ALL_404_HANDLER_TESTS_PASSED');
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
