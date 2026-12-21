const CONTACT_EMAIL = 'iamgokulvanan@gmail.com';

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'GET') {
    let formsubmitReachable = false;
    let formsubmitStatus = null;
    let cfMitigated = null;
    try {
      const probe = await fetchWithTimeout(
        'https://formsubmit.co/',
        { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' } },
        6000
      );
      formsubmitStatus = probe.status;
      cfMitigated = probe.headers.get('cf-mitigated');
      formsubmitReachable = probe.status < 400;
    } catch (err) {
      formsubmitStatus = err.name === 'AbortError' ? 'timeout' : err.message;
    }
    return res.status(200).json({
      ok: true,
      hasWeb3Forms: Boolean(process.env.WEB3FORMS_KEY),
      formsubmitReachable,
      formsubmitStatus,
      cfMitigated,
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
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim();
  const message = String(body.message || '').trim();
  const honey = String(body._honey || '').trim();

  if (honey) {
    return res.status(200).json({ success: true });
  }
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !message) {
    return res.status(400).json({ success: false, message: 'Invalid name, email, or message.' });
  }

  const web3Key = process.env.WEB3FORMS_KEY;
  if (web3Key) {
    try {
      const r = await fetchWithTimeout(
        'https://api.web3forms.com/submit',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            access_key: web3Key,
            name,
            email,
            message,
            subject: `New Portfolio Message from ${name}`,
          }),
        },
        8000
      );
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.success) {
        return res.status(200).json({ success: true, provider: 'web3forms' });
      }
      return res.status(502).json({ success: false, message: data.message || 'Web3Forms failed' });
    } catch (err) {
      return res.status(504).json({ success: false, message: err.message || 'Web3Forms timeout' });
    }
  }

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
          _subject: `New Portfolio Message from ${name}`,
          _replyto: email,
          _template: 'table',
          _captcha: 'false',
          _url: body._url || 'https://iamgokulvanan-portfolio.vercel.app/',
        }),
      },
      15000
    );
    const data = await r.json().catch(() => ({}));
    if (r.ok && (data.success === true || data.success === 'true' || data.success === 'success')) {
      return res.status(200).json({ success: true, provider: 'formsubmit' });
    }
    return res.status(r.status >= 400 ? r.status : 502).json({
      success: false,
      message: data.message || `Upstream status ${r.status}`,
    });
  } catch (err) {
    return res.status(504).json({
      success: false,
      message: err.name === 'AbortError' ? 'FormSubmit timed out' : (err.message || 'Relay failed'),
    });
  }
};
