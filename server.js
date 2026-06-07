const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const DEFAULT_PAYMENT_URL = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
const ENV_PATH = path.join(__dirname, '.env');
const orders = new Map();

loadEnvFile(ENV_PATH);

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    let value = trimmed.slice(separatorIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function getConfig() {
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const publicBaseUrl = normalizeBaseUrl(process.env.PUBLIC_BASE_URL || '');

  return {
    port: Number.isFinite(port) ? port : 3000,
    publicBaseUrl,
    tmnCode: process.env.VNPAY_TMN_CODE || '',
    hashSecret: process.env.VNPAY_HASH_SECRET || '',
    paymentUrl: process.env.VNPAY_PAYMENT_URL || DEFAULT_PAYMENT_URL,
  };
}

function getMissingConfig(config) {
  const missing = [];
  if (!config.publicBaseUrl) missing.push('PUBLIC_BASE_URL');
  if (!config.tmnCode) missing.push('VNPAY_TMN_CODE');
  if (!config.hashSecret) missing.push('VNPAY_HASH_SECRET');
  return missing;
}

function normalizeBaseUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function vnpayEncode(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*~]/g, (char) =>
      `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    )
    .replace(/%20/g, '+');
}

function normalizeParams(params) {
  const normalized = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    normalized[key] = String(value);
  }
  return normalized;
}

function buildHashData(params) {
  const normalized = normalizeParams(params);
  return Object.keys(normalized)
    .sort()
    .map((key) => `${vnpayEncode(key)}=${vnpayEncode(normalized[key])}`)
    .join('&');
}

function signVnpayParams(params, secret) {
  return crypto
    .createHmac('sha512', secret)
    .update(Buffer.from(buildHashData(params), 'utf8'))
    .digest('hex');
}

function createSignedParams(params, secret) {
  return {
    ...normalizeParams(params),
    vnp_SecureHash: signVnpayParams(params, secret),
  };
}

function stringifyParams(params) {
  const normalized = normalizeParams(params);
  return Object.keys(normalized)
    .sort()
    .map((key) => `${vnpayEncode(key)}=${vnpayEncode(normalized[key])}`)
    .join('&');
}

function extractVnpayResponseParams(searchParams) {
  const params = {};
  let secureHash = '';

  for (const [key, value] of searchParams.entries()) {
    if (!key.startsWith('vnp_')) {
      continue;
    }

    if (key === 'vnp_SecureHash') {
      secureHash = value;
      continue;
    }

    if (key === 'vnp_SecureHashType') {
      continue;
    }

    params[key] = value;
  }

  return { params, secureHash };
}

function verifyVnpaySignature(searchParams, secret) {
  const { params, secureHash } = extractVnpayResponseParams(searchParams);
  if (!secureHash || !secret) {
    return { isValid: false, params, secureHash };
  }

  const signed = signVnpayParams(params, secret);
  const isValid =
    secureHash.length === signed.length &&
    crypto.timingSafeEqual(Buffer.from(secureHash), Buffer.from(signed));

  return { isValid, params, secureHash };
}

function formatVnpayDate(date) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((part) => [part.type, part.value]),
  );

  return `${parts.year}${parts.month}${parts.day}${parts.hour}${parts.minute}${parts.second}`;
}

function formatPayDate(value) {
  if (!/^\d{14}$/.test(value || '')) {
    return value || 'Không có';
  }

  return `${value.slice(6, 8)}/${value.slice(4, 6)}/${value.slice(0, 4)} ${value.slice(8, 10)}:${value.slice(10, 12)}:${value.slice(12, 14)}`;
}

function formatCurrency(amount) {
  const number = Number(amount);
  if (!Number.isFinite(number)) {
    return 'Không có';
  }

  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(number);
}

function parseAmount(value) {
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount < 10000 || amount > 100000000) {
    return null;
  }
  return amount;
}

function createOrder(amount) {
  const createdAt = new Date();
  const random = crypto.randomBytes(4).toString('hex').toUpperCase();
  const id = `DEMO${formatVnpayDate(createdAt)}${random}`;
  const order = {
    id,
    amount,
    vnpAmount: amount * 100,
    status: 'pending',
    createdAt,
    updatedAt: createdAt,
  };

  orders.set(id, order);
  return order;
}

function buildPaymentUrl(config, order, clientIp) {
  const now = new Date();
  const expireAt = new Date(now.getTime() + 15 * 60 * 1000);
  const params = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: config.tmnCode,
    vnp_Amount: order.vnpAmount,
    vnp_CreateDate: formatVnpayDate(now),
    vnp_ExpireDate: formatVnpayDate(expireAt),
    vnp_CurrCode: 'VND',
    vnp_IpAddr: clientIp,
    vnp_Locale: 'vn',
    vnp_OrderInfo: `Thanh toan don hang ${order.id}`,
    vnp_OrderType: 'other',
    vnp_ReturnUrl: `${config.publicBaseUrl}/vnpay-return`,
    vnp_TxnRef: order.id,
  };

  const signedParams = createSignedParams(params, config.hashSecret);
  return `${config.paymentUrl}?${stringifyParams(signedParams)}`;
}

function getClientIp(req) {
  const forwardedFor = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwardedFor)
    ? forwardedFor[0]
    : forwardedFor || req.socket.remoteAddress || '127.0.0.1';

  return String(rawIp).split(',')[0].trim().replace(/^::ffff:/, '') || '127.0.0.1';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function renderPage(title, body) {
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <main class="app-shell">
    ${body}
  </main>
</body>
</html>`;
}

function renderHome({ amount = 120000, error = '' } = {}) {
  const config = getConfig();
  const missingConfig = getMissingConfig(config);
  const configNotice = missingConfig.length
    ? `<div class="notice warning">
        <strong>Thiếu cấu hình sandbox</strong>
        <span>Cần thêm ${missingConfig.map(escapeHtml).join(', ')} vào file .env trước khi thanh toán thật.</span>
      </div>`
    : `<div class="notice success">
        <strong>Cấu hình sẵn sàng</strong>
        <span>ReturnUrl: ${escapeHtml(`${config.publicBaseUrl}/vnpay-return`)}</span>
      </div>`;

  const errorNotice = error
    ? `<div class="notice danger"><strong>Lỗi</strong><span>${escapeHtml(error)}</span></div>`
    : '';

  return renderPage(
    'Demo thanh toán VNPAY',
    `<section class="payment-panel">
      <div class="brand-row">
        <div>
          <p class="eyebrow">VNPAY Sandbox</p>
          <h1>Demo thanh toán</h1>
        </div>
        <span class="badge">Node.js thuần</span>
      </div>

      ${configNotice}
      ${errorNotice}

      <div class="product">
        <div>
          <p class="product-name">Đơn hàng thực hành TMĐT</p>
          <p class="product-meta">Mã đơn sẽ được tạo tự động khi bấm thanh toán.</p>
        </div>
        <strong>${formatCurrency(amount)}</strong>
      </div>

      <form method="post" action="/create-payment" class="payment-form">
        <label for="amount">Số tiền thanh toán (VND)</label>
        <input id="amount" name="amount" type="number" min="10000" max="100000000" step="1000" value="${escapeHtml(amount)}" required>
        <button type="submit">Thanh toán qua VNPAY</button>
      </form>

      <div class="links-row">
        <a href="/vnpay-return">Trang kết quả</a>
        <a href="/health">Health check</a>
      </div>
    </section>`,
  );
}

function renderResultPage(searchParams) {
  const config = getConfig();
  const { isValid, params } = verifyVnpaySignature(searchParams, config.hashSecret);
  const responseCode = params.vnp_ResponseCode || '';
  const transactionStatus = params.vnp_TransactionStatus || '';
  const isSuccess = isValid && responseCode === '00' && transactionStatus === '00';
  const hasParams = Object.keys(params).length > 0;
  const title = isSuccess ? 'Thanh toán thành công' : 'Giao dịch thất bại';
  const statusClass = isSuccess ? 'success' : 'danger';
  const amount = params.vnp_Amount ? Number(params.vnp_Amount) / 100 : NaN;

  const rows = [
    ['Mã đơn hàng', params.vnp_TxnRef],
    ['Số tiền', formatCurrency(amount)],
    ['Ngân hàng thanh toán', params.vnp_BankCode],
    ['Mã giao dịch VNPAY', params.vnp_TransactionNo],
    ['Mã giao dịch ngân hàng', params.vnp_BankTranNo],
    ['Loại thẻ', params.vnp_CardType],
    ['Thời gian thanh toán', formatPayDate(params.vnp_PayDate)],
    ['Response code', responseCode || 'Không có'],
    ['Transaction status', transactionStatus || 'Không có'],
    ['Trạng thái chữ ký', isValid ? 'Hợp lệ' : 'Không hợp lệ'],
  ];

  const mainTable = rows
    .map(
      ([label, value]) => `<tr>
        <th>${escapeHtml(label)}</th>
        <td>${escapeHtml(value || 'Không có')}</td>
      </tr>`,
    )
    .join('');

  const rawRows = Object.keys(params)
    .sort()
    .map(
      (key) => `<tr>
        <th>${escapeHtml(key)}</th>
        <td>${escapeHtml(params[key])}</td>
      </tr>`,
    )
    .join('');

  const body = hasParams
    ? `<section class="result-panel ${statusClass}">
        <div class="result-heading">
          <p class="eyebrow">Kết quả VNPAY</p>
          <h1>${escapeHtml(title)}</h1>
        </div>

        <table class="result-table">
          <tbody>${mainTable}</tbody>
        </table>

        <h2>Dữ liệu VNPAY trả về</h2>
        <table class="result-table raw">
          <tbody>${rawRows}</tbody>
        </table>

        <a class="button-link" href="/">Tạo giao dịch mới</a>
      </section>`
    : `<section class="result-panel neutral">
        <div class="result-heading">
          <p class="eyebrow">Kết quả VNPAY</p>
          <h1>Chưa có dữ liệu giao dịch</h1>
        </div>
        <p class="empty-copy">Trang này sẽ hiển thị dữ liệu sau khi VNPAY chuyển hướng về ReturnUrl.</p>
        <a class="button-link" href="/">Quay lại thanh toán</a>
      </section>`;

  return renderPage(title, body);
}

function sendHtml(res, statusCode, html) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(html);
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';

    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        req.destroy();
        reject(new Error('Request body is too large'));
      }
    });

    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

async function handleCreatePayment(req, res) {
  const body = await readRequestBody(req);
  const form = new URLSearchParams(body);
  const amount = parseAmount(form.get('amount'));

  if (!amount) {
    sendHtml(
      res,
      400,
      renderHome({
        amount: form.get('amount') || 120000,
        error: 'Số tiền phải là số nguyên từ 10.000 đến 100.000.000 VND.',
      }),
    );
    return;
  }

  const config = getConfig();
  const missingConfig = getMissingConfig(config);
  if (missingConfig.length) {
    sendHtml(
      res,
      400,
      renderHome({
        amount,
        error: `Thiếu cấu hình: ${missingConfig.join(', ')}. Tạo file .env từ .env.example rồi chạy lại server.`,
      }),
    );
    return;
  }

  const order = createOrder(amount);
  const paymentUrl = buildPaymentUrl(config, order, getClientIp(req));
  redirect(res, paymentUrl);
}

function handleIpn(url, res) {
  const config = getConfig();
  const { isValid, params } = verifyVnpaySignature(url.searchParams, config.hashSecret);

  if (!isValid) {
    sendJson(res, 200, { RspCode: '97', Message: 'Fail checksum' });
    return;
  }

  const order = orders.get(params.vnp_TxnRef);
  if (!order) {
    sendJson(res, 200, { RspCode: '01', Message: 'Order not found' });
    return;
  }

  if (String(order.vnpAmount) !== String(params.vnp_Amount)) {
    sendJson(res, 200, { RspCode: '04', Message: 'Invalid amount' });
    return;
  }

  order.status =
    params.vnp_ResponseCode === '00' && params.vnp_TransactionStatus === '00'
      ? 'paid'
      : 'failed';
  order.updatedAt = new Date();
  order.vnpayResponse = params;

  sendJson(res, 200, { RspCode: '00', Message: 'success' });
}

function serveStyles(res) {
  const cssPath = path.join(__dirname, 'public', 'styles.css');
  fs.readFile(cssPath, 'utf8', (error, css) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/css; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    });
    res.end(css);
  });
}

async function routeRequest(req, res) {
  const host = req.headers.host || 'localhost';
  const url = new URL(req.url, `http://${host}`);

  try {
    if (req.method === 'GET' && url.pathname === '/') {
      sendHtml(res, 200, renderHome());
      return;
    }

    if (req.method === 'GET' && url.pathname === '/styles.css') {
      serveStyles(res);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/create-payment') {
      await handleCreatePayment(req, res);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/vnpay-return') {
      sendHtml(res, 200, renderResultPage(url.searchParams));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/vnpay-ipn') {
      handleIpn(url, res);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { status: 'ok' });
      return;
    }

    sendHtml(
      res,
      404,
      renderPage(
        'Không tìm thấy',
        `<section class="result-panel neutral">
          <h1>Không tìm thấy trang</h1>
          <a class="button-link" href="/">Quay lại</a>
        </section>`,
      ),
    );
  } catch (error) {
    console.error(error);
    sendHtml(
      res,
      500,
      renderPage(
        'Lỗi server',
        `<section class="result-panel danger">
          <h1>Lỗi server</h1>
          <p class="empty-copy">Vui lòng kiểm tra terminal để xem chi tiết.</p>
          <a class="button-link" href="/">Quay lại</a>
        </section>`,
      ),
    );
  }
}

function startServer() {
  const config = getConfig();
  const server = http.createServer(routeRequest);
  server.listen(config.port, () => {
    console.log(`VNPAY demo is running at http://localhost:${config.port}`);
    console.log(`ReturnUrl: ${config.publicBaseUrl || '(missing PUBLIC_BASE_URL)'}/vnpay-return`);
    console.log(`IPN URL: ${config.publicBaseUrl || '(missing PUBLIC_BASE_URL)'}/vnpay-ipn`);
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  buildHashData,
  buildPaymentUrl,
  createSignedParams,
  extractVnpayResponseParams,
  formatPayDate,
  formatVnpayDate,
  getConfig,
  parseAmount,
  signVnpayParams,
  stringifyParams,
  verifyVnpaySignature,
  vnpayEncode,
};
