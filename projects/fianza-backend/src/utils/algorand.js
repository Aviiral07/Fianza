const crypto = require('crypto');
const algosdk = require('algosdk');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function decodeBase32(input) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < input.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(input[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function decodeAlgorandAddress(address) {
  if (typeof address !== 'string' || address.length !== 58) {
    return null;
  }
  const decoded = decodeBase32(address);
  if (!decoded || decoded.length !== 36) {
    return null;
  }
  const publicKey = decoded.subarray(0, 32);
  const checksum = decoded.subarray(32, 36);
  const hash = crypto.createHash('sha512-256').update(publicKey).digest();
  const expected = hash.subarray(28, 32);
  if (!crypto.timingSafeEqual(checksum, expected)) {
    return null;
  }
  return publicKey;
}

function isValidAlgorandAddress(address) {
  return decodeAlgorandAddress(address) !== null;
}

function verifyAlgorandSignature(address, message, signatureBase64) {
  if (typeof message !== 'string' || typeof signatureBase64 !== 'string') {
    return false;
  }
  const publicKey = decodeAlgorandAddress(address);
  if (!publicKey) return false;

  let sig;
  try {
    sig = Buffer.from(signatureBase64, 'base64');
  } catch {
    return false;
  }
  if (sig.length !== 64) return false;

  try {
    const spki = Buffer.concat([ED25519_SPKI_PREFIX, publicKey]);
    const keyObj = crypto.createPublicKey({ key: spki, format: 'der', type: 'spki' });
    const prefixed = Buffer.concat([
      Buffer.from('MX', 'utf8'),
      Buffer.from(message, 'utf8'),
    ]);
    return crypto.verify(null, prefixed, keyObj, sig);
  } catch {
    return false;
  }
}

function verifySignedWalletTxn(address, expectedMessage, signedTxnBase64) {
  if (typeof expectedMessage !== 'string' || typeof signedTxnBase64 !== 'string') {
    return false;
  }
  const publicKey = decodeAlgorandAddress(address);
  if (!publicKey) return false;

  let signedBytes;
  try {
    signedBytes = Buffer.from(signedTxnBase64, 'base64');
  } catch {
    return false;
  }

  let decoded;
  try {
    decoded = algosdk.decodeSignedTransaction(new Uint8Array(signedBytes));
  } catch {
    return false;
  }

  const txn = decoded && decoded.txn;
  const sig = decoded && decoded.sig;
  if (!txn || !sig || sig.length !== 64) return false;
  if (txn.type !== 'pay' || !txn.payment) return false;

  const senderAddr = algosdk.encodeAddress(txn.sender.publicKey);
  const receiverAddr = algosdk.encodeAddress(txn.payment.receiver.publicKey);
  if (senderAddr !== address || receiverAddr !== address) return false;
  if (BigInt(txn.payment.amount || 0n) !== 0n) return false;
  if (txn.payment.closeRemainderTo || txn.rekeyTo) return false;

  const noteStr = Buffer.from(txn.note || []).toString('utf8');
  if (noteStr !== expectedMessage) return false;

  try {
    const spki = Buffer.concat([ED25519_SPKI_PREFIX, publicKey]);
    const keyObj = crypto.createPublicKey({ key: spki, format: 'der', type: 'spki' });
    const bytesToSign = Buffer.concat([
      Buffer.from('TX', 'utf8'),
      Buffer.from(algosdk.encodeUnsignedTransaction(txn)),
    ]);
    return crypto.verify(null, bytesToSign, keyObj, Buffer.from(sig));
  } catch {
    return false;
  }
}

module.exports = {
  decodeAlgorandAddress,
  isValidAlgorandAddress,
  verifyAlgorandSignature,
  verifySignedWalletTxn,
};
