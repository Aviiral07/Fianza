const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Writable } = require('node:stream');
const algosdk = require('algosdk');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

// Configure env BEFORE loading app/config modules
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/fianza-test';
process.env.JWT_SECRET = 'integration-test-secret-key-at-least-32-chars';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.COOKIE_SAMESITE = 'lax';
process.env.SESSION_DAYS = '7';
process.env.TRUST_PROXY = '0';
process.env.RETURN_TOKEN_IN_BODY = 'true';
process.env.CLOUDINARY_CLOUD_NAME = 'mock-cloud';
process.env.CLOUDINARY_API_KEY = 'mock-key';
process.env.CLOUDINARY_API_SECRET = 'mock-secret';

// Mock Cloudinary BEFORE requiring app so evidenceController picks up the stub
const cloudinaryConfig = require('../src/config/cloudinary');
const mockUploads = [];
cloudinaryConfig.getCloudinary = () => ({
  uploader: {
    upload_stream(opts, cb) {
      const chunks = [];
      const stream = new Writable({
        write(chunk, _enc, done) {
          chunks.push(chunk);
          done();
        },
        final(done) {
          const buf = Buffer.concat(chunks);
          const id = `${opts.folder}/${opts.public_id || mockUploads.length}`;
          mockUploads.push({ id, bytes: buf.length });
          cb(null, {
            secure_url: `https://res.cloudinary.com/mock/image/upload/${encodeURIComponent(id)}.png`,
            public_id: id,
          });
          done();
        },
      });
      return stream;
    },
    async destroy() {
      return { result: 'ok' };
    },
  },
});

const { createApp } = require('../src/app');
const Evidence = require('../src/models/Evidence');

function makePngBuffer(tag = 0) {
  const buf = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    tag & 0xff, (tag >>> 8) & 0xff, 0, 0,
  ]);
  return buf;
}

test('backend HTTP integration suite', async (t) => {
  let mongod;
  try {
    if (process.env.SKIP_MONGO_INTEGRATION === '1') {
      t.skip('SKIP_MONGO_INTEGRATION=1 — skipping mongodb-memory-server integration tests');
      return;
    }
    mongod = await Promise.race([
      MongoMemoryServer.create(),
      new Promise((_, reject) => {
        const timer = setTimeout(
          () => reject(new Error('mongodb-memory-server binary download/start timed out')),
          15000
        );
        timer.unref();
      }),
    ]);
  } catch (err) {
    t.skip(`mongodb-memory-server unavailable: ${err.message}`);
    return;
  }

  t.after(async () => {
    await mongoose.connection.close().catch(() => {});
    if (mongod) await mongod.stop();
  });

  await mongoose.connect(mongod.getUri());
  const app = createApp();
  const origin = 'http://localhost:5173';

  // 1. Origin guard blocks disallowed Origin on non-GET
  await t.test('origin guard blocks disallowed origins on POST', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example.com')
      .send({ email: 'x@example.com', password: 'password123' });
    assert.equal(res.status, 403);
  });

  // 2. Register landlord, tenant, stranger
  let landlordToken;
  let tenantToken;
  let strangerToken;

  await t.test('register/login/logout/me and change-password invalidates old token', async () => {
    const regL = await request(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({
        name: 'Landlord One',
        email: 'landlord@example.com',
        password: 'password123',
        role: 'landlord',
      });
    assert.equal(regL.status, 201);
    landlordToken = regL.body.token;

    const regT = await request(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({
        name: 'Tenant One',
        email: 'tenant@example.com',
        password: 'password123',
        role: 'tenant',
      });
    assert.equal(regT.status, 201);
    tenantToken = regT.body.token;

    const regS = await request(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({
        name: 'Stranger One',
        email: 'stranger@example.com',
        password: 'password123',
        role: 'tenant',
      });
    assert.equal(regS.status, 201);
    strangerToken = regS.body.token;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${landlordToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.role, 'landlord');

    const cpRes = await request(app)
      .post('/api/auth/change-password')
      .set('Origin', origin)
      .set('Authorization', `Bearer ${strangerToken}`)
      .send({ currentPassword: 'password123', newPassword: 'newPassword456' });
    assert.equal(cpRes.status, 200);
    const oldStrangerToken = strangerToken;
    strangerToken = cpRes.body.token;

    const staleMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${oldStrangerToken}`);
    assert.equal(staleMe.status, 401);

    const logoutRes = await request(app).post('/api/auth/logout').set('Origin', origin);
    assert.equal(logoutRes.status, 200);
  });

  // 3. Wallet challenge / link (signedTxn fallback) / unlink
  const landlordAcct = algosdk.generateAccount();
  const tenantAcct = algosdk.generateAccount();
  const dummyParams = {
    fee: 1000,
    flatFee: true,
    firstValid: 1,
    lastValid: 1000,
    genesisID: 'testnet-v1.0',
    genesisHash: new Uint8Array(32).fill(7),
  };

  async function linkAccountViaTxn(token, acct) {
    const addr = acct.addr.toString();
    const ch = await request(app)
      .post('/api/wallet/challenge')
      .set('Origin', origin)
      .set('Authorization', `Bearer ${token}`)
      .send({ address: addr });
    assert.equal(ch.status, 201);
    const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
      sender: addr,
      receiver: addr,
      amount: 0,
      note: new TextEncoder().encode(ch.body.message),
      suggestedParams: dummyParams,
    });
    const signedTxn = Buffer.from(txn.signTxn(acct.sk)).toString('base64');
    const link = await request(app)
      .post('/api/wallet/link')
      .set('Origin', origin)
      .set('Authorization', `Bearer ${token}`)
      .send({ address: addr, signedTxn });
    assert.equal(link.status, 200);
    assert.equal(link.body.walletAddress, addr);
  }

  await t.test('wallet challenge/link (signedTxn) and unlink', async () => {
    await linkAccountViaTxn(landlordToken, landlordAcct);
    await linkAccountViaTxn(tenantToken, tenantAcct);
    const unlinkRes = await request(app)
      .delete('/api/wallet')
      .set('Origin', origin)
      .set('Authorization', `Bearer ${tenantToken}`);
    assert.equal(unlinkRes.status, 200);
    // Re-link for escrow test
    await linkAccountViaTxn(tenantToken, tenantAcct);
  });

  // 4. Agreements lifecycle + role guards + 404 for non-parties
  let agreementId;
  await t.test('agreements create/edit/accept/cancel/escrow-link and non-party 404', async () => {
    // Tenant cannot create agreement
    const forbid = await request(app)
      .post('/api/agreements')
      .set('Origin', origin)
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        property: { address: '123 St' },
        rentStart: '2026-01-01',
        rentEnd: '2026-12-31',
        depositMicroAlgo: 1000000,
      });
    assert.equal(forbid.status, 403);

    const created = await request(app)
      .post('/api/agreements')
      .set('Origin', origin)
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({
        property: { address: '42 Main St', description: '2BHK' },
        rentStart: '2026-01-01',
        rentEnd: '2026-12-31',
        depositMicroAlgo: 5000000,
      });
    assert.equal(created.status, 201);
    agreementId = created.body.agreement._id;
    const inviteCode = created.body.inviteCode;

    // Edit while pending
    const edited = await request(app)
      .patch(`/api/agreements/${agreementId}`)
      .set('Origin', origin)
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({ conditions: 'No smoking' });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.agreement.conditions, 'No smoking');

    // Non-party gets 404
    const nonParty = await request(app)
      .get(`/api/agreements/${agreementId}`)
      .set('Authorization', `Bearer ${strangerToken}`);
    assert.equal(nonParty.status, 404);

    // Tenant accepts invite
    const accepted = await request(app)
      .post('/api/agreements/accept')
      .set('Origin', origin)
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({ inviteCode });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.agreement.status, 'active');

    // Escrow link once
    const linked = await request(app)
      .post(`/api/agreements/${agreementId}/escrow`)
      .set('Origin', origin)
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({ appId: 123456 });
    assert.equal(linked.status, 200);
    assert.equal(linked.body.agreement.escrow.appId, 123456);

    // Cancel blocked after escrow linked
    const cancelBlocked = await request(app)
      .post(`/api/agreements/${agreementId}/cancel`)
      .set('Origin', origin)
      .set('Authorization', `Bearer ${landlordToken}`);
    assert.equal(cancelBlocked.status, 409);

    // Separate pending agreement can be cancelled
    const temp = await request(app)
      .post('/api/agreements')
      .set('Origin', origin)
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({
        property: { address: '99 Temp Rd' },
        rentStart: '2026-01-01',
        rentEnd: '2026-06-01',
        depositMicroAlgo: 1000000,
      });
    const cancelled = await request(app)
      .post(`/api/agreements/${temp.body.agreement._id}/cancel`)
      .set('Origin', origin)
      .set('Authorization', `Bearer ${landlordToken}`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.agreement.status, 'cancelled');
  });

  // 5. Evidence upload sniffing, duplicate hash, 50-file limit, digest
  await t.test('evidence upload sniffing, duplicate rejection, digest, and 50-file limit', async () => {
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const badRes = await request(app)
      .post(`/api/agreements/${agreementId}/evidence`)
      .set('Origin', origin)
      .set('Authorization', `Bearer ${tenantToken}`)
      .field('kind', 'move_in')
      .attach('image', svgBuf, { filename: 'evil.svg', contentType: 'image/png' });
    assert.equal(badRes.status, 400);

    const pngBuf = makePngBuffer(1);
    const okRes = await request(app)
      .post(`/api/agreements/${agreementId}/evidence`)
      .set('Origin', origin)
      .set('Authorization', `Bearer ${tenantToken}`)
      .field('kind', 'move_in')
      .attach('image', pngBuf, { filename: 'room.png', contentType: 'image/png' });
    assert.equal(okRes.status, 201);

    // Duplicate hash rejected
    const dupRes = await request(app)
      .post(`/api/agreements/${agreementId}/evidence`)
      .set('Origin', origin)
      .set('Authorization', `Bearer ${landlordToken}`)
      .field('kind', 'move_in')
      .attach('image', pngBuf, { filename: 'room2.png', contentType: 'image/png' });
    assert.equal(dupRes.status, 409);

    // Digest endpoint returns 64-hex sha256
    const digRes = await request(app)
      .get(`/api/agreements/${agreementId}/evidence/digest`)
      .set('Authorization', `Bearer ${tenantToken}`);
    assert.equal(digRes.status, 200);
    assert.match(digRes.body.digest, /^[0-9a-f]{64}$/);
    assert.equal(digRes.body.count, 1);

    // Seed 49 more move_in records to hit MAX_PER_KIND=50
    const docs = Array.from({ length: 49 }, (_, i) => ({
      agreement: agreementId,
      uploader: okRes.body.evidence.uploader,
      kind: 'move_in',
      url: `https://res.cloudinary.com/mock/seed-${i}.png`,
      publicId: `seed-${i}`,
      sha256: crypto.createHash('sha256').update(`seed-${i}`).digest('hex'),
      bytes: 16,
      mimeType: 'image/png',
    }));
    await Evidence.insertMany(docs);

    const overRes = await request(app)
      .post(`/api/agreements/${agreementId}/evidence`)
      .set('Origin', origin)
      .set('Authorization', `Bearer ${tenantToken}`)
      .field('kind', 'move_in')
      .attach('image', makePngBuffer(99), { filename: 'extra.png', contentType: 'image/png' });
    assert.equal(overRes.status, 409);
  });

  // 6. Error responses do not leak internals
  await t.test('error responses do not leak stack traces or internals', async () => {
    const castErr = await request(app)
      .get('/api/agreements/not-a-valid-id')
      .set('Authorization', `Bearer ${landlordToken}`);
    assert.equal(castErr.status, 400);
    assert.equal(castErr.body.stack, undefined);

    const badJson = await request(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .set('Content-Type', 'application/json')
      .send('{bad json');
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.stack, undefined);
  });

  // 7. Auth rate limit returns 429
  await t.test('auth endpoint rate limit returns 429', async () => {
    let saw429 = false;
    for (let i = 0; i < 12; i += 1) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('Origin', origin)
        .send({ email: 'nobody@example.com', password: 'wrongpassword' });
      if (res.status === 429) {
        saw429 = true;
        break;
      }
    }
    assert.equal(saw429, true);
  });
});
