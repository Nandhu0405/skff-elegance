import nodemailer from 'nodemailer';

let cachedTransporter = null;
let cachedConfigSignature = '';

function getSmtpConfig() {
  const enabledRaw = (process.env.EMAIL_ENABLED || '').trim().toLowerCase();
  const host = (process.env.SMTP_HOST || '').trim();
  const portRaw = (process.env.SMTP_PORT || '587').trim();
  const port = Number(portRaw) || 587;
  const secureRaw = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureRaw === 'true' || port === 465;
  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASS || '';

  return {
    explicitlyDisabled: enabledRaw === 'false',
    host,
    port,
    secure,
    user,
    pass,
  };
}

export function isEmailEnabled() {
  const cfg = getSmtpConfig();
  if (cfg.explicitlyDisabled) return false;
  return Boolean(cfg.host && cfg.user && cfg.pass);
}

export function getEmailFrom() {
  const configured = (process.env.EMAIL_FROM || '').trim();
  if (configured) return configured;
  const user = (process.env.SMTP_USER || '').trim();
  return user ? `SKFF Platform <${user}>` : 'SKFF Platform <no-reply@skff.com>';
}

/**
 * Returns a cached Nodemailer transporter configured from environment variables,
 * or null if email delivery is disabled or incomplete.
 */
export function getTransporter() {
  if (!isEmailEnabled()) {
    return null;
  }

  const cfg = getSmtpConfig();
  const signature = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}`;

  if (cachedTransporter && cachedConfigSignature === signature) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });
  cachedConfigSignature = signature;

  return cachedTransporter;
}
