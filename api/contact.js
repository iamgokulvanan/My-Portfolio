const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'iamgokulvanan@gmail.com';
const EMAIL_SUBJECT = 'New Portfolio Contact Message - Gokul Vanan';

// Basic in-memory rate limit (per warm serverless instance): max 5 requests per 10 min per IP
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 5;
const rateBuckets = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  // Prune stale buckets if map grows
  if (rateBuckets.size > 500) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now > v.resetAt) rateBuckets.delete(k);
    }
  }
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= RATE_MAX) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  bucket.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function getClientIp(req) {
  const fwd = req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip']);
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildEmailText({ name, email, subject, message, sentAt }) {
  return [
    'New Contact Form Submission',
    '',
    `Visitor Name: ${name}`,
    `Visitor Email: ${email}`,
    `Subject: ${subject}`,
    `Message: ${message}`,
    `Submission Date: ${sentAt}`,
  ].join('\n');
}

function buildEmailHtml({ name, email, subject, message, sourceUrl, sentAt }) {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeSubject = escapeHtml(subject);
  const safeMessage = escapeHtml(message).replace(/\r?\n/g, '<br>');
  const safeUrl = escapeHtml(sourceUrl);
  const safeDate = escapeHtml(sentAt);
  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f6f1ea;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#201812;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5d8c8;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:#14110f;color:#e7c698;">
        <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;opacity:.85;">Portfolio Contact</div>
        <h2 style="margin:6px 0 0;font-size:20px;font-weight:600;color:#f5ede3;">New Contact Form Submission</h2>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;width:135px;font-size:13px;color:#66574a;font-weight:600;">Visitor Name</td>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:14px;color:#201812;">${safeName}</td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:13px;color:#66574a;font-weight:600;">Visitor Email</td>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:14px;"><a href="mailto:${safeEmail}" style="color:#8b5723;text-decoration:none;">${safeEmail}</a></td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:13px;color:#66574a;font-weight:600;">Subject</td>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:14px;color:#201812;">${safeSubject}</td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:13px;color:#66574a;font-weight:600;">Submission Date</td>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:13px;color:#66574a;">${safeDate}</td>
          </tr>
          <tr>
            <td style="padding:12px 0 4px;font-size:13px;color:#66574a;font-weight:600;vertical-align:top;">Message</td>
            <td style="padding:12px 0 4px;font-size:14px;line-height:1.65;color:#201812;">${safeMessage}</td>
          </tr>
        </table>
        <p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #eee4d8;font-size:12px;color:#7a6a5c;">
          Reply directly to this email to respond to ${safeName}. Submitted via <a href="${safeUrl}" style="color:#8b5723;">${safeUrl}</a>.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function hasEmailJS() {
  return Boolean(
    process.env.EMAILJS_SERVICE_ID &&
    process.env.EMAILJS_TEMPLATE_ID &&
    process.env.EMAILJS_PUBLIC_KEY
  );
}

function detectActiveProvider() {
  if (process.env.RESEND_API_KEY) return 'resend';
  if (hasEmailJS()) return 'emailjs';
  if (process.env.BREVO_API_KEY) return 'brevo';
  if (process.env.WEB3FORMS_KEY) return 'web3forms';
  return 'formsubmit';
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const provider = detectActiveProvider();
    return res.status(200).json({
      ok: true,
      provider,
      hasResend: Boolean(process.env.RESEND_API_KEY),
      hasEmailJS: hasEmailJS(),
      hasBrevo: Boolean(process.env.BREVO_API_KEY),
      hasWeb3Forms: Boolean(process.env.WEB3FORMS_KEY),
      configured: provider !== 'formsubmit',
    });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ success: false, message: 'Method not allowed.' });
  }

  let body = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body || '{}');
    } catch (_) {
      return res.status(400).json({ success: false, message: 'Invalid JSON payload.' });
    }
  } else {
    body = req.body || {};
  }

  const name = String(body.name || '').trim().slice(0, 120);
  const email = String(body.email || '').trim().slice(0, 180);
  const visitorSubject = String(body.subject || 'Portfolio Inquiry').trim().slice(0, 160) || 'Portfolio Inquiry';
  const message = String(body.message || '').trim().slice(0, 5000);
  const honey = String(body._honey || '').trim();
  const sourceUrl = String(body._url || 'https://iamgokulvanan-portfolio.vercel.app/').slice(0, 300);

  // Silent honeypot drop for bots
  if (honey) {
    return res.status(200).json({ success: true });
  }

  // Strict field validation
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 2) {
    return res.status(400).json({
      success: false,
      code: 'validation_error',
      message: 'Please enter a valid name, email address, subject, and message.',
    });
  }

  // Basic rate limit
  const rl = checkRateLimit(getClientIp(req));
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return res.status(429).json({
      success: false,
      code: 'rate_limited',
      message: 'Too many messages sent. Please wait a few minutes and try again.',
    });
  }

  const sentAt = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' IST';
  const text = buildEmailText({ name, email, subject: visitorSubject, message, sentAt });
  const html = buildEmailHtml({ name, email, subject: visitorSubject, message, sourceUrl, sentAt });

  // 1. Resend (recommended: free tier, instant delivery to iamgokulvanan@gmail.com)
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const fromAddr = process.env.RESEND_FROM || 'Gokul Vanan Portfolio <onboarding@resend.dev>';
      const r = await fetchWithTimeout(
        'https://api.resend.com/emails',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            from: fromAddr,
            to: [CONTACT_EMAIL],
            reply_to: email,
            subject: EMAIL_SUBJECT,
            text,
            html,
          }),
        },
        7000
      );
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.id) {
        return res.status(200).json({ success: true, provider: 'resend' });
      }
      return res.status(502).json({
        success: false,
        provider: 'resend',
        code: 'provider_error',
        message: data.message || data.name || `Resend failed (${r.status})`,
      });
    } catch (err) {
      return res.status(504).json({
        success: false,
        provider: 'resend',
        code: 'upstream_timeout',
        message: err.name === 'AbortError' ? 'Resend timed out' : (err.message || 'Resend error'),
      });
    }
  }

  // 2. EmailJS REST API (credentials kept in Vercel Environment Variables)
  if (hasEmailJS()) {
    try {
      const payload = {
        service_id: process.env.EMAILJS_SERVICE_ID,
        template_id: process.env.EMAILJS_TEMPLATE_ID,
        user_id: process.env.EMAILJS_PUBLIC_KEY,
        template_params: {
          to_email: CONTACT_EMAIL,
          visitor_name: name,
          visitor_email: email,
          from_name: name,
          from_email: email,
          reply_to: email,
          subject: EMAIL_SUBJECT,
          visitor_subject: visitorSubject,
          message,
          submission_date: sentAt,
          formatted_message: text,
        },
      };
      if (process.env.EMAILJS_PRIVATE_KEY) {
        payload.accessToken = process.env.EMAILJS_PRIVATE_KEY;
      }
      const r = await fetchWithTimeout(
        'https://api.emailjs.com/api/v1.0/email/send',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/plain, application/json',
            Origin: 'https://iamgokulvanan-portfolio.vercel.app',
          },
          body: JSON.stringify(payload),
        },
        7000
      );
      if (r.ok) {
        return res.status(200).json({ success: true, provider: 'emailjs' });
      }
      const errText = await r.text().catch(() => '');
      return res.status(502).json({
        success: false,
        provider: 'emailjs',
        code: 'provider_error',
        message: errText || `EmailJS failed (${r.status})`,
      });
    } catch (err) {
      return res.status(504).json({
        success: false,
        provider: 'emailjs',
        code: 'upstream_timeout',
        message: err.name === 'AbortError' ? 'EmailJS timed out' : (err.message || 'EmailJS error'),
      });
    }
  }

  // 3. Brevo REST API
  const brevoKey = process.env.BREVO_API_KEY;
  if (brevoKey) {
    try {
      const senderEmail = process.env.BREVO_SENDER_EMAIL || CONTACT_EMAIL;
      const r = await fetchWithTimeout(
        'https://api.brevo.com/v3/smtp/email',
        {
          method: 'POST',
          headers: {
            'api-key': brevoKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sender: { name: 'Gokul Vanan Portfolio', email: senderEmail },
            to: [{ email: CONTACT_EMAIL }],
            replyTo: { email, name },
            subject: EMAIL_SUBJECT,
            htmlContent: html,
            textContent: text,
          }),
        },
        7000
      );
      const data = await r.json().catch(() => ({}));
      if (r.ok && (data.messageId || r.status === 201 || r.status === 200)) {
        return res.status(200).json({ success: true, provider: 'brevo' });
      }
      return res.status(502).json({
        success: false,
        provider: 'brevo',
        code: 'provider_error',
        message: data.message || `Brevo failed (${r.status})`,
      });
    } catch (err) {
      return res.status(504).json({
        success: false,
        provider: 'brevo',
        code: 'upstream_timeout',
        message: err.name === 'AbortError' ? 'Brevo timed out' : (err.message || 'Brevo error'),
      });
    }
  }

  // 4. Web3Forms (signals client-side fallback if Cloudflare blocks server IP)
  const web3Key = process.env.WEB3FORMS_KEY;
  if (web3Key) {
    try {
      const r = await fetchWithTimeout(
        'https://api.web3forms.com/submit',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Origin: 'https://iamgokulvanan-portfolio.vercel.app',
            Referer: 'https://iamgokulvanan-portfolio.vercel.app/',
          },
          body: JSON.stringify({
            access_key: web3Key,
            name,
            email,
            message: text,
            subject: EMAIL_SUBJECT,
            replyto: email,
          }),
        },
        7000
      );
      const ct = r.headers.get('content-type') || '';
      if (r.status === 403 || !ct.includes('json')) {
        return res.status(200).json({
          success: false,
          provider: 'web3forms',
          fallback: 'web3forms_client',
          accessKey: web3Key,
          subject: EMAIL_SUBJECT,
          formattedMessage: text,
        });
      }
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.success) {
        return res.status(200).json({ success: true, provider: 'web3forms' });
      }
      return res.status(502).json({
        success: false,
        provider: 'web3forms',
        code: 'provider_error',
        message: data.message || 'Web3Forms failed',
      });
    } catch (err) {
      return res.status(200).json({
        success: false,
        provider: 'web3forms',
        fallback: 'web3forms_client',
        accessKey: web3Key,
        subject: EMAIL_SUBJECT,
        formattedMessage: text,
      });
    }
  }

  // 5. FormSubmit fallback (only if no API credentials are configured)
  try {
    const r = await fetchWithTimeout(
      `https://formsubmit.co/ajax/${CONTACT_EMAIL}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: 'https://iamgokulvanan-portfolio.vercel.app',
          Referer: 'https://iamgokulvanan-portfolio.vercel.app/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        },
        body: JSON.stringify({
          'Visitor Name': name,
          'Visitor Email': email,
          Subject: visitorSubject,
          Message: message,
          'Submission Date': sentAt,
          _subject: EMAIL_SUBJECT,
          _replyto: email,
          _template: 'table',
          _captcha: 'false',
          _url: sourceUrl,
        }),
      },
      4500
    );
    const data = await r.json().catch(() => ({}));
    if (r.ok && (data.success === true || data.success === 'true' || data.success === 'success')) {
      return res.status(200).json({ success: true, provider: 'formsubmit' });
    }
    return res.status(r.status >= 400 ? r.status : 502).json({
      success: false,
      provider: 'formsubmit',
      code: data.message && /activat/i.test(data.message) ? 'needs_activation' : 'upstream_error',
      message: data.message || `FormSubmit returned status ${r.status}`,
    });
  } catch (err) {
    return res.status(503).json({
      success: false,
      provider: 'formsubmit',
      code: 'upstream_timeout',
      message: 'No email API provider is configured and FormSubmit timed out. Add RESEND_API_KEY (or EMAILJS_* / BREVO_API_KEY / WEB3FORMS_KEY) in Vercel Environment Variables.',
    });
  }
};
