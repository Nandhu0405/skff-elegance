import { getTransporter, getEmailFrom, isEmailEnabled } from '../config/mailer.js';
import User, { USER_ROLES } from '../models/User.js';

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSubject(value) {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

async function sendEmailSafe({ to, subject, text, html }) {
  try {
    if (!isEmailEnabled()) {
      return { sent: false, skipped: true };
    }

    const transporter = getTransporter();
    if (!transporter) {
      return { sent: false, skipped: true };
    }

    const recipients = (Array.isArray(to) ? to : [to])
      .map((addr) => (typeof addr === 'string' ? addr.trim().toLowerCase() : ''))
      .filter(Boolean);

    const uniqueRecipients = Array.from(new Set(recipients));
    if (uniqueRecipients.length === 0) {
      return { sent: false, skipped: true };
    }

    await transporter.sendMail({
      from: getEmailFrom(),
      to: uniqueRecipients.join(', '),
      subject: sanitizeSubject(subject),
      text,
      html,
    });

    return { sent: true };
  } catch (error) {
    const safeReason = error?.code || error?.responseCode || error?.message || 'Unknown transport error';
    console.error(`Email notification failed: ${safeReason}`);
    return { sent: false, error: true };
  }
}

async function getActiveAdminEmails() {
  const emails = new Set();

  const envAdmins = (process.env.ADMIN_NOTIFICATION_EMAIL || '').trim();
  if (envAdmins) {
    for (const entry of envAdmins.split(',')) {
      const cleaned = entry.trim().toLowerCase();
      if (cleaned) emails.add(cleaned);
    }
  }

  try {
    const admins = await User.find({
      role: USER_ROLES.ADMIN,
      isActive: { $ne: false },
    })
      .select('email')
      .lean();

    for (const admin of admins || []) {
      if (admin?.email) {
        emails.add(String(admin.email).trim().toLowerCase());
      }
    }
  } catch {
    // Do not fail notifications if admin lookup encounters a transient error
  }

  return Array.from(emails);
}

async function getActiveSalesExecutive(userRef) {
  if (!userRef) return null;
  const userId = userRef._id ? userRef._id : userRef;

  try {
    const user = await User.findById(userId)
      .select('name email role isActive')
      .lean();

    if (!user || user.isActive === false || !user.email) {
      return null;
    }
    if (user.role !== USER_ROLES.SALES_EXECUTIVE) {
      return null;
    }
    return user;
  } catch {
    return null;
  }
}

function formatItemsHtml(items = []) {
  return items
    .map(
      (item) =>
        `<li><strong>${escapeHtml(item.productName)}</strong> (${escapeHtml(item.sku)}) — Qty: ${escapeHtml(
          item.quantity
        )}${item.packSize ? ` (${escapeHtml(item.packSize)})` : ''}</li>`
    )
    .join('');
}

/**
 * 1. New order created – notify active Admins.
 */
export async function notifyAdminNewOrder(order) {
  try {
    if (!order) return { sent: false, skipped: true };
    const adminEmails = await getActiveAdminEmails();
    if (adminEmails.length === 0) return { sent: false, skipped: true };

    const subject = `New Order Received: ${order.orderNumber}`;
    const text = [
      `A new order has been placed on SKFF.`,
      `Order Number: ${order.orderNumber}`,
      `Customer: ${order.customerName} (${order.customerEmail})`,
      `Total Amount: ${order.totalAmount}`,
      `Status: ${order.status}`,
    ].join('\n');

    const html = `
      <h2>New Order Received</h2>
      <p><strong>Order Number:</strong> ${escapeHtml(order.orderNumber)}</p>
      <p><strong>Customer:</strong> ${escapeHtml(order.customerName)} (${escapeHtml(order.customerEmail)})</p>
      <p><strong>Phone:</strong> ${escapeHtml(order.customerPhone)}</p>
      <p><strong>Delivery Address:</strong> ${escapeHtml(order.deliveryAddress)}</p>
      <p><strong>Total Amount:</strong> ${escapeHtml(order.totalAmount)}</p>
      <p><strong>Status:</strong> ${escapeHtml(order.status)}</p>
      <ul>${formatItemsHtml(order.items)}</ul>
    `;

    return await sendEmailSafe({ to: adminEmails, subject, text, html });
  } catch {
    return { sent: false, error: true };
  }
}

/**
 * 2. Order confirmed, shipped, or delivered – notify the customer.
 */
export async function notifyCustomerOrderStatus(order) {
  try {
    if (!order || !order.customerEmail) return { sent: false, skipped: true };
    const notifiableStatuses = ['CONFIRMED', 'SHIPPED', 'DELIVERED'];
    if (!notifiableStatuses.includes(order.status)) {
      return { sent: false, skipped: true };
    }

    const tracking = order.tracking || {};
    const subject = `Order ${order.orderNumber} Update: ${order.status}`;

    const trackingLines = [];
    if (tracking.carrier) trackingLines.push(`Carrier: ${tracking.carrier}`);
    if (tracking.trackingNumber) trackingLines.push(`Tracking Number: ${tracking.trackingNumber}`);
    if (tracking.trackingUrl) trackingLines.push(`Tracking URL: ${tracking.trackingUrl}`);

    const text = [
      `Hello ${order.customerName},`,
      `Your SKFF order ${order.orderNumber} is now ${order.status}.`,
      ...trackingLines,
    ].join('\n');

    const trackingHtml = trackingLines.length
      ? `<h3>Shipment Tracking</h3>
         ${tracking.carrier ? `<p><strong>Carrier:</strong> ${escapeHtml(tracking.carrier)}</p>` : ''}
         ${tracking.trackingNumber ? `<p><strong>Tracking Number:</strong> ${escapeHtml(tracking.trackingNumber)}</p>` : ''}
         ${tracking.trackingUrl ? `<p><strong>Tracking Link:</strong> ${escapeHtml(tracking.trackingUrl)}</p>` : ''}`
      : '';

    const html = `
      <h2>Order Status Update</h2>
      <p>Hello ${escapeHtml(order.customerName)},</p>
      <p>Your order <strong>${escapeHtml(order.orderNumber)}</strong> status is now <strong>${escapeHtml(order.status)}</strong>.</p>
      <p><strong>Total Amount:</strong> ${escapeHtml(order.totalAmount)}</p>
      ${trackingHtml}
    `;

    return await sendEmailSafe({ to: order.customerEmail, subject, text, html });
  } catch {
    return { sent: false, error: true };
  }
}

/**
 * 3. New quotation received – notify active Admins.
 */
export async function notifyAdminNewQuotation(quotation) {
  try {
    if (!quotation) return { sent: false, skipped: true };
    const adminEmails = await getActiveAdminEmails();
    if (adminEmails.length === 0) return { sent: false, skipped: true };

    const subject = `New Quotation Request: ${quotation.quotationNumber}`;
    const text = [
      `A new quotation request has been submitted.`,
      `Quotation Number: ${quotation.quotationNumber}`,
      `Customer: ${quotation.customerName} (${quotation.customerEmail})`,
      `Company: ${quotation.companyName || 'N/A'}`,
      `Status: ${quotation.status}`,
    ].join('\n');

    const html = `
      <h2>New Quotation Request</h2>
      <p><strong>Quotation Number:</strong> ${escapeHtml(quotation.quotationNumber)}</p>
      <p><strong>Customer:</strong> ${escapeHtml(quotation.customerName)} (${escapeHtml(quotation.customerEmail)})</p>
      <p><strong>Company:</strong> ${escapeHtml(quotation.companyName || 'N/A')}</p>
      <p><strong>Status:</strong> ${escapeHtml(quotation.status)}</p>
      <ul>${formatItemsHtml(quotation.items)}</ul>
    `;

    return await sendEmailSafe({ to: adminEmails, subject, text, html });
  } catch {
    return { sent: false, error: true };
  }
}

/**
 * 4. Quotation status updated – notify the relevant Sales Executive.
 */
export async function notifySalesExecutiveQuotationStatus(quotation) {
  try {
    if (!quotation) return { sent: false, skipped: true };
    const executive = await getActiveSalesExecutive(quotation.requestedBy);
    if (!executive) return { sent: false, skipped: true };

    const subject = `Quotation ${quotation.quotationNumber} Updated: ${quotation.status}`;
    const text = [
      `Hello ${executive.name},`,
      `Quotation ${quotation.quotationNumber} for ${quotation.customerName} is now ${quotation.status}.`,
      quotation.totalAmount !== null && quotation.totalAmount !== undefined
        ? `Total Quoted Amount: ${quotation.totalAmount}`
        : '',
      quotation.adminNotes ? `Admin Notes: ${quotation.adminNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const html = `
      <h2>Quotation Status Update</h2>
      <p>Hello ${escapeHtml(executive.name)},</p>
      <p>Quotation <strong>${escapeHtml(quotation.quotationNumber)}</strong> for ${escapeHtml(
        quotation.customerName
      )} is now <strong>${escapeHtml(quotation.status)}</strong>.</p>
      ${
        quotation.totalAmount !== null && quotation.totalAmount !== undefined
          ? `<p><strong>Total Quoted Amount:</strong> ${escapeHtml(quotation.totalAmount)}</p>`
          : ''
      }
      ${
        quotation.adminNotes
          ? `<p><strong>Admin Notes:</strong> ${escapeHtml(quotation.adminNotes)}</p>`
          : ''
      }
    `;

    return await sendEmailSafe({ to: executive.email, subject, text, html });
  } catch {
    return { sent: false, error: true };
  }
}

/**
 * 5. New sample request received – notify active Admins.
 */
export async function notifyAdminNewSampleRequest(sampleRequest) {
  try {
    if (!sampleRequest) return { sent: false, skipped: true };
    const adminEmails = await getActiveAdminEmails();
    if (adminEmails.length === 0) return { sent: false, skipped: true };

    const subject = `New Sample Request: ${sampleRequest.sampleRequestNumber}`;
    const text = [
      `A new sample request has been submitted.`,
      `Sample Request Number: ${sampleRequest.sampleRequestNumber}`,
      `Customer: ${sampleRequest.customerName} (${sampleRequest.customerEmail})`,
      `Company: ${sampleRequest.companyName || 'N/A'}`,
      `Status: ${sampleRequest.status}`,
    ].join('\n');

    const html = `
      <h2>New Sample Request</h2>
      <p><strong>Request Number:</strong> ${escapeHtml(sampleRequest.sampleRequestNumber)}</p>
      <p><strong>Customer:</strong> ${escapeHtml(sampleRequest.customerName)} (${escapeHtml(
        sampleRequest.customerEmail
      )})</p>
      <p><strong>Company:</strong> ${escapeHtml(sampleRequest.companyName || 'N/A')}</p>
      <p><strong>Status:</strong> ${escapeHtml(sampleRequest.status)}</p>
      <ul>${formatItemsHtml(sampleRequest.items)}</ul>
    `;

    return await sendEmailSafe({ to: adminEmails, subject, text, html });
  } catch {
    return { sent: false, error: true };
  }
}

/**
 * 6. Sample request status updated – notify the relevant Sales Executive.
 */
export async function notifySalesExecutiveSampleStatus(sampleRequest) {
  try {
    if (!sampleRequest) return { sent: false, skipped: true };
    const executive = await getActiveSalesExecutive(sampleRequest.requestedBy);
    if (!executive) return { sent: false, skipped: true };

    const subject = `Sample Request ${sampleRequest.sampleRequestNumber} Updated: ${sampleRequest.status}`;
    const text = [
      `Hello ${executive.name},`,
      `Sample Request ${sampleRequest.sampleRequestNumber} for ${sampleRequest.customerName} is now ${sampleRequest.status}.`,
      sampleRequest.adminNotes ? `Admin Notes: ${sampleRequest.adminNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const html = `
      <h2>Sample Request Status Update</h2>
      <p>Hello ${escapeHtml(executive.name)},</p>
      <p>Sample Request <strong>${escapeHtml(sampleRequest.sampleRequestNumber)}</strong> for ${escapeHtml(
        sampleRequest.customerName
      )} is now <strong>${escapeHtml(sampleRequest.status)}</strong>.</p>
      ${
        sampleRequest.adminNotes
          ? `<p><strong>Admin Notes:</strong> ${escapeHtml(sampleRequest.adminNotes)}</p>`
          : ''
      }
    `;

    return await sendEmailSafe({ to: executive.email, subject, text, html });
  } catch {
    return { sent: false, error: true };
  }
}
