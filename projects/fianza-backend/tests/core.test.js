const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { loadEnv } = require('../src/config/env');
const {
  requireNonEmptyString,
  validateEmail,
  validatePassword,
  validateSelfRegisterRole,
} = require('../src/utils/validators');
const {
  isValidAlgorandAddress,
  verifyAlgorandSignature,
  verifySignedWalletTxn,
} = require('../src/utils/algorand');
const algosdk = require('algosdk');
const { createOriginGuard } = require('../src/middleware/originGuard');
const { requireRole } = require('../src/middleware/roleGuard');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function encodeBase32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function makeAlgorandKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const rawPub = spki.subarray(spki.length - 32);
  const checksum = crypto.createHash('sha512-256').update(rawPub).digest().subarray(28, 32);
  const address = encodeBase32(Buffer.concat([rawPub, checksum]));
  return { address, privateKey };
}

test('loadEnv validates required vars and enforces rules', () => {
  const valid = {
    MONGO_URI: 'mongodb://localhost:27017/fianza',
    JWT_SECRET: 'a'.repeat(32),
    CORS_ORIGIN: 'http://localhost:5173,https://app.example.com',
    COOKIE_SAMESITE: 'none',
    SESSION_DAYS: '7',
    TRUST_PROXY: '1',
  };
  const cfg = loadEnv(valid);
  assert.equal(cfg.cookieSecure, true);
  assert.deepEqual(cfg.corsOrigins, ['http://localhost:5173', 'https://app.example.com']);
  assert.equal(cfg.trustProxy, 1);

  assert.throws(() => loadEnv({ ...valid, MONGO_URI: '' }), /MONGO_URI/);
  assert.throws(() => loadEnv({ ...valid, JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(() => loadEnv({ ...valid, CORS_ORIGIN: '*' }), /CORS_ORIGIN/);
  assert.throws(() => loadEnv({ ...valid, COOKIE_SAMESITE: 'invalid' }), /COOKIE_SAMESITE/);
});

test('validators reject non-strings and enforce bounds', () => {
  assert.equal(requireNonEmptyString({ $ne: null }, 'name').ok, false);
  assert.equal(validateEmail('  Alice@Example.COM ').value, 'alice@example.com');
  assert.equal(validateEmail({ $gt: '' }).ok, false);
  assert.equal(validatePassword('short').ok, false);
  assert.equal(validatePassword('a'.repeat(73)).ok, false);
  assert.equal(validatePassword('validPass123').ok, true);
  assert.equal(validateSelfRegisterRole(undefined).value, 'tenant');
  assert.equal(validateSelfRegisterRole('landlord').value, 'landlord');
  assert.equal(validateSelfRegisterRole('arbiter').ok, false);
});

test('algorand address checksum and Ed25519 MX signature verification', () => {
  const { address, privateKey } = makeAlgorandKeypair();
  assert.equal(isValidAlgorandAddress(address), true);
  assert.equal(isValidAlgorandAddress(address.slice(0, -1) + (address.endsWith('A') ? 'B' : 'A')), false);
  assert.equal(isValidAlgorandAddress('not-an-address'), false);

  const message = 'Fianza wallet link|nonce:abc123';
  const prefixed = Buffer.concat([Buffer.from('MX', 'utf8'), Buffer.from(message, 'utf8')]);
  const sig = crypto.sign(null, prefixed, privateKey).toString('base64');

  assert.equal(verifyAlgorandSignature(address, message, sig), true);
  assert.equal(verifyAlgorandSignature(address, message + 'x', sig), false);
});

test('verifySignedWalletTxn validates 0-ALGO self-payment txn and rejects tampered/wrong cases', () => {
  const acct = algosdk.generateAccount();
  const other = algosdk.generateAccount();
  const addr = acct.addr.toString();
  const message = 'Fianza wallet link|nonce:txn123';
  const params = {
    fee: 1000,
    flatFee: true,
    firstValid: 1000,
    lastValid: 2000,
    genesisID: 'testnet-v1.0',
    genesisHash: new Uint8Array(32).fill(1),
  };

  const makeSigned = (signerAcct, sender, receiver, noteStr) => {
    const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
      sender,
      receiver,
      amount: 0,
      note: new TextEncoder().encode(noteStr),
      suggestedParams: params,
    });
    return Buffer.from(txn.signTxn(signerAcct.sk)).toString('base64');
  };

  const validSigned = makeSigned(acct, addr, addr, message);
  assert.equal(verifySignedWalletTxn(addr, message, validSigned), true);

  // Tampered note
  assert.equal(verifySignedWalletTxn(addr, message + 'tampered', validSigned), false);

  // Wrong sender
  const wrongSender = makeSigned(other, other.addr.toString(), addr, message);
  assert.equal(verifySignedWalletTxn(addr, message, wrongSender), false);

  // Wrong signature (signed by other key for addr)
  const wrongSig = makeSigned(other, addr, addr, message);
  assert.equal(verifySignedWalletTxn(addr, message, wrongSig), false);
});

test('originGuard blocks disallowed origins on non-GET requests', () => {
  const guard = createOriginGuard(['https://fianza.example.com']);
  const makeRes = () => {
    const out = { statusCode: 200, body: null };
    return {
      status(code) {
        out.statusCode = code;
        return this;
      },
      json(data) {
        out.body = data;
        return this;
      },
      out,
    };
  };

  let called = false;
  guard({ method: 'GET', get: () => 'https://evil.com' }, makeRes().out, () => {
    called = true;
  });
  assert.equal(called, true);

  const resBlocked = makeRes();
  let blockedNext = false;
  guard({ method: 'POST', get: (h) => (h === 'origin' ? 'https://evil.com' : undefined) }, resBlocked, () => {
    blockedNext = true;
  });
  assert.equal(blockedNext, false);
  assert.equal(resBlocked.out.statusCode, 403);

  let allowedNext = false;
  guard(
    { method: 'POST', get: (h) => (h === 'origin' ? 'https://fianza.example.com' : undefined) },
    makeRes(),
    () => {
      allowedNext = true;
    }
  );
  assert.equal(allowedNext, true);
});

test('requireRole enforces allowed roles', () => {
  const mw = requireRole('landlord', 'arbiter');
  const res = {
    statusCode: 200,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json() {
      return this;
    },
  };
  let nextCalled = false;
  mw({ user: { role: 'tenant' } }, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);

  mw({ user: { role: 'landlord' } }, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
});
