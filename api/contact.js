const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'iamgokulvanan@gmail.com';

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildEmailHtml({ name, email, message, sourceUrl, sentAt }) {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeMessage = escapeHtml(message).replace(/\r?\n/g, '<br>');
  const safeUrl = escapeHtml(sourceUrl);
  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f6f1ea;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#201812;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5d8c8;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:#14110f;color:#e7c698;">
        <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;opacity:.85;">Portfolio Contact</div>
        <h2 style="margin:6px 0 0;font-size:20px;font-weight:600;color:#f5ede3;">New Message from ${safeName}</h2>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;width:110px;font-size:13px;color:#66574a;font-weight:600;">Name</td>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:14px;color:#201812;">${safeName}</td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:13px;color:#66574a;font-weight:600;">Email</td>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:14px;"><a href="mailto:${safeEmail}" style="color:#8b5723;text-decoration:none;">${safeEmail}</a></td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:13px;color:#66574a;font-weight:600;">Sent</td>
            <td style="padding:10px 0;border-bottom:1px solid #eee4d8;font-size:13px;color:#66574a;">${escapeHtml(sentAt)}</td>
          </tr>
          <tr>
            <td style="padding:12px 0 4px;font-size:13px;color:#66574a;font-weight:600;vertical-align:top;">Message</td>
            <td style="padding:12px 0 4px;font-size:14px;line-height:1.65;color:#201812;">${safeMessage}</td>
          </tr>
        </table>
        <p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #eee4d8;font-size:12px;color:#7a6a5c;">
          Reply directly to this email to respond to ${safeName}. Sent from <a href="${safeUrl}" style="color:#8b5723;">${safeUrl}</a>.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildEmailText({ name, email, message, sourceUrl, sentAt }) {
  return [
    `New Portfolio Message from ${name}`,
    `--------------------------------`,
    `Name:    ${name}`,
    `Email:   ${email}`,
    `Sent:    ${sentAt}`,
    `Source:  ${sourceUrl}`,
    '',
    'Message:',
    message,
  ].join('\n');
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

function detectActiveProvider() {
  if (process.env.RESEND_API_KEY) return 'resend';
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
      hasBrevo: Boolean(process.env.BREVO_API_KEY),
      hasWeb3Forms: Boolean(process.env.WEB3FORMS_KEY),
      configured: provider !== 'formsubmit',
    });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ success: false, message: 'Method not allowed' });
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
  const message = String(body.message || '').trim().slice(0, 5000);
  const honey = String(body._honey || '').trim();
  const sourceUrl = String(body._url || 'https://iamgokulvanan-portfolio.vercel.app/').slice(0, 300);

  if (honey) {
    return res.status(200).json({ success: true });
  }
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !message) {
    return res.status(400).json({ success: false, message: 'Please provide a valid name, email, and message.' });
  }

  const subject = `New Portfolio Message from ${name}`;
  const sentAt = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' IST';
  const html = buildEmailHtml({ name, email, message, sourceUrl, sentAt });
  const text = buildEmailText({ name, email, message, sourceUrl, sentAt });

  // 1. Resend (recommended: free tier, instant server-side delivery to iamgokulvanan@gmail.com)
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const fromAddr = process.env.RESEND_FROM || 'Portfolio Contact <onboarding@resend.dev>';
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
            subject,
            html,
            text,
          }),
        },
        7500
      );
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.id) {
        return res.status(200).json({ success: true, provider: 'resend' });
      }
      return res.status(502).json({
        success: false,
        provider: 'resend',
        message: data.message || data.name || `Resend failed (${r.status})`,
      });
    } catch (err) {
      return res.status(504).json({
        success: false,
        provider: 'resend',
        message: err.name === 'AbortError' ? 'Resend timed out' : (err.message || 'Resend error'),
      });
    }
  }

  // 2. Brevo (free tier: 300 emails/day, direct REST API)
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
            sender: { name: 'Portfolio Contact', email: senderEmail },
            to: [{ email: CONTACT_EMAIL }],
            replyTo: { email, name },
            subject,
            htmlContent: html,
            textContent: text,
          }),
        },
        7500
      );
      const data = await r.json().catch(() => ({}));
      if (r.ok && (data.messageId || r.status === 201 || r.status === 200)) {
        return res.status(200).json({ success: true, provider: 'brevo' });
      }
      return res.status(502).json({
        success: false,
        provider: 'brevo',
        message: data.message || `Brevo failed (${r.status})`,
      });
    } catch (err) {
      return res.status(504).json({
        success: false,
        provider: 'brevo',
        message: err.name === 'AbortError' ? 'Brevo timed out' : (err.message || 'Brevo error'),
      });
    }
  }

  // 3. Web3Forms (note: server-side requests may hit Cloudflare 403, so signal browser fallback)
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
            message,
            subject,
            replyto: email,
          }),
        },
        7500
      );
      const ct = r.headers.get('content-type') || '';
      if (r.status === 403 || !ct.includes('json')) {
        return res.status(200).json({
          success: false,
          provider: 'web3forms',
          fallback: 'web3forms_client',
          accessKey: web3Key,
        });
      }
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.success) {
        return res.status(200).json({ success: true, provider: 'web3forms' });
      }
      return res.status(502).json({
        success: false,
        provider: 'web3forms',
        message: data.message || 'Web3Forms failed',
      });
    } catch (err) {
      return res.status(200).json({
        success: false,
        provider: 'web3forms',
        fallback: 'web3forms_client',
        accessKey: web3Key,
      });
    }
  }

  // 4. FormSubmit last-resort fallback (short timeout to avoid Vercel bare 504)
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
          name,
          email,
          message,
          _subject: subject,
          _replyto: email,
          _template: 'table',
          _captcha: 'false',
          _url: sourceUrl,
        }),
      },
      7500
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
    return res.status(504).json({
      success: false,
      provider: 'formsubmit',
      code: 'upstream_timeout',
      message: err.name === 'AbortError'
        ? 'Email relay timed out. Add RESEND_API_KEY (or BREVO_API_KEY / WEB3FORMS_KEY) in Vercel Environment Variables for instant delivery.'
        : (err.message || 'Relay failed'),
    });
  }
};
