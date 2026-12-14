import assert from 'node:assert/strict';
import net from 'node:net';
import { EventEmitter } from 'node:events';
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

function decodeQuotedPrintable(input) {
  return input
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractSubjectAndDecodedBody(rawMessage) {
  const normalized = rawMessage.replace(/\r\n/g, '\n');
  const splitIdx = normalized.indexOf('\n\n');
  const headerBlock = splitIdx >= 0 ? normalized.slice(0, splitIdx) : normalized;
  const bodyBlock = splitIdx >= 0 ? normalized.slice(splitIdx + 2) : '';

  const unfoldedHeaders = headerBlock.replace(/\n[ \t]+/g, ' ');
  const subjectMatch = unfoldedHeaders.match(/^Subject:\s*(.*)$/im);
  const toMatch = unfoldedHeaders.match(/^To:\s*(.*)$/im);

  return {
    subject: subjectMatch ? subjectMatch[1].trim() : '',
    toHeader: toMatch ? toMatch[1].trim() : '',
    decodedBody: decodeQuotedPrintable(bodyBlock),
  };
}

/**
 * Lightweight local loopback SMTP server (RFC 5321 subset) that captures
 * outbound Nodemailer messages in memory without sending any real emails.
 */
function createLoopbackSmtpCapture() {
  const events = new EventEmitter();
  const captured = [];

  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let authLoginStep = 0;
    let current = { mailFrom: '', rcptTo: [], dataLines: [] };

    socket.write('220 localhost Loopback Test SMTP Ready\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');

      while (true) {
        const idx = buffer.indexOf('\n');
        if (idx === -1) break;
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);

        if (inData) {
          if (line === '.') {
            inData = false;
            const raw = current.dataLines.join('\r\n');
            const parsed = extractSubjectAndDecodedBody(raw);
            const record = {
              mailFrom: current.mailFrom,
              rcptTo: [...current.rcptTo],
              raw,
              ...parsed,
            };
            captured.push(record);
            events.emit('email', record);
            current = { mailFrom: '', rcptTo: [], dataLines: [] };
            socket.write('250 2.0.0 Ok: captured\r\n');
          } else {
            current.dataLines.push(line.startsWith('..') ? line.slice(1) : line);
          }
          continue;
        }

        if (authLoginStep === 1) {
          authLoginStep = 2;
          socket.write('334 UGFzc3dvcmQ6\r\n');
          continue;
        }
        if (authLoginStep === 2) {
          authLoginStep = 0;
          socket.write('235 2.7.0 Authentication successful\r\n');
          continue;
        }

        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO')) {
          socket.write('250-localhost\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (upper.startsWith('HELO')) {
          socket.write('250 localhost\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) {
          socket.write('235 2.7.0 Authentication successful\r\n');
        } else if (upper === 'AUTH LOGIN') {
          authLoginStep = 1;
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          current.mailFrom = line.slice(10).trim();
          socket.write('250 2.1.0 OK\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          const addr = line.slice(8).trim().replace(/^<|>$/g, '').toLowerCase();
          current.rcptTo.push(addr);
          socket.write('250 2.1.5 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          current.dataLines = [];
          socket.write('354 Start mail input; end with <CRLF>.<CRLF>\r\n');
        } else if (upper === 'RSET') {
          current = { mailFrom: '', rcptTo: [], dataLines: [] };
          socket.write('250 2.0.0 OK\r\n');
        } else if (upper === 'NOOP') {
          socket.write('250 2.0.0 OK\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 2.0.0 OK\r\n');
        }
      }
    });
  });

  function waitForNewEmail(startIndex, timeoutMs = 5000) {
    if (captured.length > startIndex) {
      return Promise.resolve(captured[startIndex]);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        events.off('email', onEmail);
        reject(new Error(`Timed out waiting for captured email at index ${startIndex}`));
      }, timeoutMs);

      function onEmail() {
        if (captured.length > startIndex) {
          clearTimeout(timer);
          events.off('email', onEmail);
          resolve(captured[startIndex]);
        }
      }
      events.on('email', onEmail);
    });
  }

  return { server, captured, waitForNewEmail };
}

async function getClosedLoopbackPort() {
  const temp = net.createServer();
  await new Promise((resolve) => temp.listen(0, '127.0.0.1', resolve));
  const port = temp.address().port;
  await new Promise((resolve) => temp.close(resolve));
  return port;
}

const ENV_KEYS = [
  'EMAIL_ENABLED',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'EMAIL_FROM',
  'ADMIN_NOTIFICATION_EMAIL',
];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

let httpServer = null;
let smtpCapture = null;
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

  // Start local loopback SMTP capture server (never uses Mailtrap)
  smtpCapture = createLoopbackSmtpCapture();
  await new Promise((resolve) => smtpCapture.server.listen(0, '127.0.0.1', resolve));
  const smtpPort = smtpCapture.server.address().port;

  process.env.EMAIL_ENABLED = 'true';
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(smtpPort);
  process.env.SMTP_SECURE = 'false';
  process.env.SMTP_USER = 'loopback-test-user';
  process.env.SMTP_PASS = 'loopback-test-pass';
  process.env.EMAIL_FROM = 'SKFF Test <no-reply@example.com>';
  process.env.ADMIN_NOTIFICATION_EMAIL = '';

  await new Promise((resolve) => {
    httpServer = app.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  const suffix = Date.now();
  const activeAdminEmail = `notify_admin_active_${suffix}@example.com`;
  const inactiveAdminEmail = `notify_admin_inactive_${suffix}@example.com`;
  const activeExecEmail = `notify_exec_active_${suffix}@example.com`;
  const inactiveExecEmail = `notify_exec_inactive_${suffix}@example.com`;
  const customerOrderEmail = `notify_customer_${suffix}@example.com`;
  const customerQuotEmail = `notify_quot_customer_${suffix}@example.com`;
  const customerSampleEmail = `notify_sample_customer_${suffix}@example.com`;
  const testPass = 'NotifyTestPass1!';

  const [activeAdmin, inactiveAdmin, activeExec, inactiveExec] = await User.create([
    {
      name: 'Active Notify Admin',
      email: activeAdminEmail,
      password: testPass,
      role: USER_ROLES.ADMIN,
      isActive: true,
    },
    {
      name: 'Inactive Notify Admin',
      email: inactiveAdminEmail,
      password: testPass,
      role: USER_ROLES.ADMIN,
      isActive: false,
    },
    {
      name: 'Active Notify Exec',
      email: activeExecEmail,
      password: testPass,
      role: USER_ROLES.SALES_EXECUTIVE,
      isActive: true,
    },
    {
      name: 'Inactive Notify Exec',
      email: inactiveExecEmail,
      password: testPass,
      role: USER_ROLES.SALES_EXECUTIVE,
      isActive: false,
    },
  ]);
  createdUserIds.push(activeAdmin._id, inactiveAdmin._id, activeExec._id, inactiveExec._id);

  const testProduct = await Product.create({
    productName: `Notification Aroma ${suffix}`,
    sku: `NTF-${suffix}`,
    category: 'Flavours',
    description: 'Isolated test product for email notification integration tests',
    packSizes: ['1 kg Bottle', '5 kg Canister'],
    availabilityStatus: 'IN_STOCK',
    stockQuantity: 100,
    price: 120,
    isActive: true,
  });
  createdProductIds.push(testProduct._id);

  // Login as active ADMIN and active SALES_EXECUTIVE
  const adminLoginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: activeAdminEmail, password: testPass }),
  });
  const adminLoginJson = await adminLoginRes.json();
  assert.equal(adminLoginRes.status, 200);
  const adminToken = adminLoginJson.token;

  const execLoginRes = await fetch(`${baseUrl}/api/auth/sales-executive/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: activeExecEmail, password: testPass }),
  });
  const execLoginJson = await execLoginRes.json();
  assert.equal(execLoginRes.status, 200);
  const execToken = execLoginJson.token;

  const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` };
  const execHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${execToken}` };

  // ==============================================================
  // TRIGGER 1: New order created -> notify active Admins only
  // ==============================================================
  let idxBefore = smtpCapture.captured.length;
  const orderCreateRes = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: execHeaders,
    body: JSON.stringify({
      customerName: 'Acme <Labs> & Co',
      customerEmail: customerOrderEmail,
      customerPhone: '9876543210',
      deliveryAddress: 'Mumbai Test Lab',
      items: [{ productId: testProduct._id.toString(), quantity: 2, packSize: '1 kg Bottle' }],
    }),
  });
  const orderCreateJson = await orderCreateRes.json();
  assert.equal(orderCreateRes.status, 201);
  const orderId = orderCreateJson.order._id;
  const orderNumber = orderCreateJson.order.orderNumber;
  createdOrderIds.push(orderId);

  const mail1 = await smtpCapture.waitForNewEmail(idxBefore);
  results.push({
    test: '1. New order -> Admin notification (active ADMIN included, inactive ADMIN excluded, HTML escaped)',
    actual: `status=${orderCreateRes.status}, subject="${mail1.subject}", toActive=${mail1.rcptTo.includes(activeAdminEmail)}, toInactive=${mail1.rcptTo.includes(inactiveAdminEmail)}, escaped=${mail1.decodedBody.includes('Acme &lt;Labs&gt; &amp; Co')}`,
    pass:
      orderCreateRes.status === 201 &&
      mail1.subject.includes(`New Order Received: ${orderNumber}`) &&
      mail1.rcptTo.includes(activeAdminEmail) &&
      !mail1.rcptTo.includes(inactiveAdminEmail) &&
      mail1.decodedBody.includes('Acme &lt;Labs&gt; &amp; Co'),
  });

  // ==============================================================
  // TRIGGER 2: Order status CONFIRMED / SHIPPED / DELIVERED -> Customer
  // ==============================================================
  idxBefore = smtpCapture.captured.length;
  const confRes = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'CONFIRMED' }),
  });
  assert.equal(confRes.status, 200);
  const mail2Confirmed = await smtpCapture.waitForNewEmail(idxBefore);

  // PROCESSING should NOT notify customer
  const countBeforeProc = smtpCapture.captured.length;
  const procRes = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'PROCESSING' }),
  });
  assert.equal(procRes.status, 200);
  await new Promise((r) => setTimeout(r, 250));
  const processingSilent = smtpCapture.captured.length === countBeforeProc;

  idxBefore = smtpCapture.captured.length;
  const shipRes = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({
      status: 'SHIPPED',
      tracking: {
        carrier: 'Loopback Express',
        trackingNumber: 'LB-12345',
        trackingUrl: 'https://track.example.com/LB-12345',
      },
    }),
  });
  assert.equal(shipRes.status, 200);
  const mail2Shipped = await smtpCapture.waitForNewEmail(idxBefore);

  idxBefore = smtpCapture.captured.length;
  const delivRes = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'DELIVERED' }),
  });
  assert.equal(delivRes.status, 200);
  const mail2Delivered = await smtpCapture.waitForNewEmail(idxBefore);

  results.push({
    test: '2. Order status (CONFIRMED, SHIPPED w/ tracking, DELIVERED) -> Customer (and PROCESSING silent)',
    actual: `confirmed=${mail2Confirmed.rcptTo.includes(customerOrderEmail)}, processingSilent=${processingSilent}, shipped=${mail2Shipped.rcptTo.includes(customerOrderEmail)} & tracking=${mail2Shipped.decodedBody.includes('LB-12345')}, delivered=${mail2Delivered.rcptTo.includes(customerOrderEmail)}`,
    pass:
      mail2Confirmed.rcptTo.includes(customerOrderEmail) &&
      mail2Confirmed.subject.includes(`Order ${orderNumber} Update: CONFIRMED`) &&
      processingSilent &&
      mail2Shipped.rcptTo.includes(customerOrderEmail) &&
      mail2Shipped.subject.includes(`Order ${orderNumber} Update: SHIPPED`) &&
      mail2Shipped.decodedBody.includes('LB-12345') &&
      mail2Delivered.rcptTo.includes(customerOrderEmail) &&
      mail2Delivered.subject.includes(`Order ${orderNumber} Update: DELIVERED`),
  });

  // ==============================================================
  // TRIGGER 3: New quotation -> Admin notification
  // ==============================================================
  idxBefore = smtpCapture.captured.length;
  const quotCreateRes = await fetch(`${baseUrl}/api/quotations`, {
    method: 'POST',
    headers: execHeaders,
    body: JSON.stringify({
      customerName: 'Quotation Customer',
      customerEmail: customerQuotEmail,
      customerPhone: '9876543211',
      companyName: 'Test Flavours Co',
      deliveryAddress: 'Pune Lab',
      items: [{ productId: testProduct._id.toString(), quantity: 10, packSize: '5 kg Canister' }],
    }),
  });
  const quotCreateJson = await quotCreateRes.json();
  assert.equal(quotCreateRes.status, 201);
  const quotId = quotCreateJson.quotation._id;
  const quotNumber = quotCreateJson.quotation.quotationNumber;
  createdQuotationIds.push(quotId);

  const mail3 = await smtpCapture.waitForNewEmail(idxBefore);
  results.push({
    test: '3. New quotation -> Admin notification (active ADMIN included, inactive ADMIN excluded)',
    actual: `status=${quotCreateRes.status}, subject="${mail3.subject}", toActive=${mail3.rcptTo.includes(activeAdminEmail)}, toInactive=${mail3.rcptTo.includes(inactiveAdminEmail)}`,
    pass:
      quotCreateRes.status === 201 &&
      mail3.subject.includes(`New Quotation Request: ${quotNumber}`) &&
      mail3.rcptTo.includes(activeAdminEmail) &&
      !mail3.rcptTo.includes(inactiveAdminEmail),
  });

  // ==============================================================
  // TRIGGER 4: Quotation status -> Sales Executive (+ inactive exec excluded)
  // ==============================================================
  idxBefore = smtpCapture.captured.length;
  const quotQuoteRes = await fetch(`${baseUrl}/api/quotations/${quotId}`, {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({
      status: 'QUOTED',
      adminNotes: 'Volume discount applied',
      items: [{ productId: testProduct._id.toString(), unitPrice: 95 }],
    }),
  });
  assert.equal(quotQuoteRes.status, 200);
  const mail4 = await smtpCapture.waitForNewEmail(idxBefore);

  // Inactive SALES_EXECUTIVE must NOT receive quotation status emails
  const inactiveQuot = await Quotation.create({
    quotationNumber: `RFQ-INACT-${suffix}`,
    requestedBy: inactiveExec._id,
    requestedByRole: USER_ROLES.SALES_EXECUTIVE,
    customerName: 'Inactive Exec Customer',
    customerEmail: customerQuotEmail,
    customerPhone: '9876543212',
    deliveryAddress: 'Delhi',
    items: [
      {
        product: testProduct._id,
        productName: testProduct.productName,
        sku: testProduct.sku,
        quantity: 2,
      },
    ],
  });
  createdQuotationIds.push(inactiveQuot._id);
  const countBeforeInactiveQuot = smtpCapture.captured.length;
  const inactiveQuotUpd = await fetch(`${baseUrl}/api/quotations/${inactiveQuot._id}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'UNDER_REVIEW' }),
  });
  assert.equal(inactiveQuotUpd.status, 200);
  await new Promise((r) => setTimeout(r, 250));
  const inactiveQuotSilent =
    smtpCapture.captured.length === countBeforeInactiveQuot &&
    !smtpCapture.captured.some((m) => m.rcptTo.includes(inactiveExecEmail));

  results.push({
    test: '4. Quotation status -> Sales Executive (active receives QUOTED, inactive excluded)',
    actual: `status=${quotQuoteRes.status}, subject="${mail4.subject}", toExec=${mail4.rcptTo.includes(activeExecEmail)}, hasAmount=${mail4.decodedBody.includes('950')}, inactiveSilent=${inactiveQuotSilent}`,
    pass:
      quotQuoteRes.status === 200 &&
      mail4.subject.includes(`Quotation ${quotNumber} Updated: QUOTED`) &&
      mail4.rcptTo.includes(activeExecEmail) &&
      mail4.decodedBody.includes('950') &&
      inactiveQuotSilent,
  });

  // ==============================================================
  // TRIGGER 5: New sample request -> Admin notification
  // ==============================================================
  idxBefore = smtpCapture.captured.length;
  const sampleCreateRes = await fetch(`${baseUrl}/api/sample-requests`, {
    method: 'POST',
    headers: execHeaders,
    body: JSON.stringify({
      customerName: 'Sample Customer',
      customerEmail: customerSampleEmail,
      customerPhone: '9876543213',
      companyName: 'R&D Perfumes',
      deliveryAddress: 'Bengaluru Lab',
      items: [{ productId: testProduct._id.toString(), quantity: 1, packSize: '50 ml' }],
    }),
  });
  const sampleCreateJson = await sampleCreateRes.json();
  assert.equal(sampleCreateRes.status, 201);
  const sampleId = sampleCreateJson.sampleRequest._id;
  const sampleNumber = sampleCreateJson.sampleRequest.sampleRequestNumber;
  createdSampleIds.push(sampleId);

  const mail5 = await smtpCapture.waitForNewEmail(idxBefore);
  results.push({
    test: '5. New sample request -> Admin notification (active ADMIN included, inactive ADMIN excluded)',
    actual: `status=${sampleCreateRes.status}, subject="${mail5.subject}", toActive=${mail5.rcptTo.includes(activeAdminEmail)}, toInactive=${mail5.rcptTo.includes(inactiveAdminEmail)}`,
    pass:
      sampleCreateRes.status === 201 &&
      mail5.subject.includes(`New Sample Request: ${sampleNumber}`) &&
      mail5.rcptTo.includes(activeAdminEmail) &&
      !mail5.rcptTo.includes(inactiveAdminEmail),
  });

  // ==============================================================
  // TRIGGER 6: Sample status -> Sales Executive (+ inactive exec excluded)
  // ==============================================================
  idxBefore = smtpCapture.captured.length;
  const sampleReviewRes = await fetch(`${baseUrl}/api/sample-requests/${sampleId}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'UNDER_REVIEW', adminNotes: 'Checking sample stock' }),
  });
  assert.equal(sampleReviewRes.status, 200);
  await smtpCapture.waitForNewEmail(idxBefore);

  idxBefore = smtpCapture.captured.length;
  const sampleApproveRes = await fetch(`${baseUrl}/api/sample-requests/${sampleId}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'APPROVED', adminNotes: 'Approved for <lab> dispatch' }),
  });
  assert.equal(sampleApproveRes.status, 200);
  const mail6 = await smtpCapture.waitForNewEmail(idxBefore);

  // Inactive SALES_EXECUTIVE must NOT receive sample request status emails
  const inactiveSample = await SampleRequest.create({
    sampleRequestNumber: `SAMPLE-INACT-${suffix}`,
    requestedBy: inactiveExec._id,
    requestedByRole: USER_ROLES.SALES_EXECUTIVE,
    customerName: 'Inactive Sample Cust',
    customerEmail: customerSampleEmail,
    customerPhone: '9876543214',
    deliveryAddress: 'Hyderabad',
    items: [
      {
        product: testProduct._id,
        productName: testProduct.productName,
        sku: testProduct.sku,
        packSize: '50 ml',
        quantity: 1,
      },
    ],
  });
  createdSampleIds.push(inactiveSample._id);
  const countBeforeInactiveSample = smtpCapture.captured.length;
  const inactiveSampleUpd = await fetch(`${baseUrl}/api/sample-requests/${inactiveSample._id}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'UNDER_REVIEW' }),
  });
  assert.equal(inactiveSampleUpd.status, 200);
  await new Promise((r) => setTimeout(r, 250));
  const inactiveSampleSilent =
    smtpCapture.captured.length === countBeforeInactiveSample &&
    !smtpCapture.captured.some((m) => m.rcptTo.includes(inactiveExecEmail));

  results.push({
    test: '6. Sample status -> Sales Executive (active receives APPROVED w/ escaped notes, inactive excluded)',
    actual: `status=${sampleApproveRes.status}, subject="${mail6.subject}", toExec=${mail6.rcptTo.includes(activeExecEmail)}, escaped=${mail6.decodedBody.includes('Approved for &lt;lab&gt; dispatch')}, inactiveSilent=${inactiveSampleSilent}`,
    pass:
      sampleApproveRes.status === 200 &&
      mail6.subject.includes(`Sample Request ${sampleNumber} Updated: APPROVED`) &&
      mail6.rcptTo.includes(activeExecEmail) &&
      mail6.decodedBody.includes('Approved for &lt;lab&gt; dispatch') &&
      inactiveSampleSilent,
  });

  // ==============================================================
  // 7. SMTP failure must not fail API requests
  // ==============================================================
  const closedPort = await getClosedLoopbackPort();
  process.env.SMTP_PORT = String(closedPort);

  const origConsoleError = console.error;
  const loggedErrors = [];
  console.error = (...args) => {
    loggedErrors.push(args.map(String).join(' '));
  };

  let failTestRes;
  try {
    failTestRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: execHeaders,
      body: JSON.stringify({
        customerName: 'SMTP Down Customer',
        customerEmail: customerOrderEmail,
        customerPhone: '9876543215',
        deliveryAddress: 'Chennai',
        items: [{ productId: testProduct._id.toString(), quantity: 1 }],
      }),
    });
    const failTestJson = await failTestRes.json();
    if (failTestJson.order?._id) createdOrderIds.push(failTestJson.order._id);
    // Wait briefly for the background sendEmailSafe catch handler
    await new Promise((r) => setTimeout(r, 500));
  } finally {
    console.error = origConsoleError;
  }

  const secretLeakedInLogs = loggedErrors.some(
    (msg) => msg.includes('loopback-test-pass') || msg.includes('loopback-test-user')
  );
  results.push({
    test: '7. SMTP connection failure is non-blocking (API returns 201 and logs no secrets)',
    actual: `status=${failTestRes.status}, loggedFailure=${loggedErrors.some((m) => m.includes('Email notification failed'))}, secretLeaked=${secretLeakedInLogs}`,
    pass:
      failTestRes.status === 201 &&
      loggedErrors.some((m) => m.includes('Email notification failed')) &&
      !secretLeakedInLogs,
  });

  // ==============================================================
  // 8. Verify original skff DB remained untouched
  // ==============================================================
  const skffAfter = await getDbCounts('skff');
  results.push({
    test: '8. Original skff database collection counts remain completely untouched',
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
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = savedEnv[k];
    }
  }

  if (mongoose.connection.readyState === 1) {
    if (createdSampleIds.length > 0) await SampleRequest.deleteMany({ _id: { $in: createdSampleIds } });
    if (createdQuotationIds.length > 0) await Quotation.deleteMany({ _id: { $in: createdQuotationIds } });
    if (createdOrderIds.length > 0) await Order.deleteMany({ _id: { $in: createdOrderIds } });
    if (createdProductIds.length > 0) await Product.deleteMany({ _id: { $in: createdProductIds } });
    if (createdUserIds.length > 0) await User.deleteMany({ _id: { $in: createdUserIds } });
  }
  if (httpServer) {
    httpServer.closeAllConnections?.();
    await new Promise((resolve) => httpServer.close(resolve));
  }
  if (smtpCapture?.server) {
    smtpCapture.server.closeAllConnections?.();
    await new Promise((resolve) => smtpCapture.server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
