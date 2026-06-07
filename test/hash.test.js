const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  buildHashData,
  createSignedParams,
  formatPayDate,
  parseAmount,
  signVnpayParams,
  verifyVnpaySignature,
  vnpayEncode,
} = require('../server');

test('vnpayEncode matches VNPAY form-url-encoded style', () => {
  assert.equal(vnpayEncode('Thanh toan don hang DEMO 1'), 'Thanh+toan+don+hang+DEMO+1');
  assert.equal(vnpayEncode('https://example.com/vnpay-return'), 'https%3A%2F%2Fexample.com%2Fvnpay-return');
});

test('buildHashData sorts params by key', () => {
  const params = {
    vnp_TmnCode: 'TESTCODE',
    vnp_Command: 'pay',
    vnp_Amount: '12000000',
    vnp_OrderInfo: 'Thanh toan don hang DEMO 1',
  };

  assert.equal(
    buildHashData(params),
    'vnp_Amount=12000000&vnp_Command=pay&vnp_OrderInfo=Thanh+toan+don+hang+DEMO+1&vnp_TmnCode=TESTCODE',
  );
});

test('signVnpayParams creates a sha512 hmac hex digest', () => {
  const signature = signVnpayParams({ vnp_TxnRef: 'DEMO1', vnp_Amount: '1000000' }, 'secret');

  assert.match(signature, /^[a-f0-9]{128}$/);
});

test('verifyVnpaySignature accepts valid signature and rejects tampered params', () => {
  const secret = 'secret';
  const signed = createSignedParams(
    {
      vnp_TxnRef: 'DEMO1',
      vnp_Amount: '1000000',
      vnp_ResponseCode: '00',
      vnp_TransactionStatus: '00',
    },
    secret,
  );

  const validSearchParams = new URLSearchParams(signed);
  assert.equal(verifyVnpaySignature(validSearchParams, secret).isValid, true);

  const tamperedSearchParams = new URLSearchParams(signed);
  tamperedSearchParams.set('vnp_Amount', '2000000');
  assert.equal(verifyVnpaySignature(tamperedSearchParams, secret).isValid, false);
});

test('parseAmount only accepts practical integer VND values', () => {
  assert.equal(parseAmount('10000'), 10000);
  assert.equal(parseAmount('9999'), null);
  assert.equal(parseAmount('12000.5'), null);
  assert.equal(parseAmount('abc'), null);
});

test('formatPayDate renders VNPAY yyyyMMddHHmmss values', () => {
  assert.equal(formatPayDate('20260607153045'), '07/06/2026 15:30:45');
  assert.equal(formatPayDate('bad-value'), 'bad-value');
});
