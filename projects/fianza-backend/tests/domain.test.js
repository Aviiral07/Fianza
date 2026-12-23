const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { sniffImageMagicBytes } = require('../src/utils/imageSniffer');
const { computeEvidenceDigest } = require('../src/utils/evidenceDigest');
const { validateAssessmentPayload } = require('../src/services/aiAssessment');
const { parseCoinGeckoAlgoInr } = require('../src/routes/rateRoutes');

test('sniffImageMagicBytes accepts JPEG/PNG/GIF/WebP and rejects SVG/text', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const gif = Buffer.from('GIF89a000000', 'ascii');
  const webp = Buffer.concat([Buffer.from('RIFF1234WEBP', 'ascii')]);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');

  assert.equal(sniffImageMagicBytes(jpeg), 'image/jpeg');
  assert.equal(sniffImageMagicBytes(png), 'image/png');
  assert.equal(sniffImageMagicBytes(gif), 'image/gif');
  assert.equal(sniffImageMagicBytes(webp), 'image/webp');
  assert.equal(sniffImageMagicBytes(svg), null);
  assert.equal(sniffImageMagicBytes(Buffer.from('tiny')), null);
});

test('computeEvidenceDigest is deterministic and ordered by createdAt then id', () => {
  const a = {
    _id: '2',
    kind: 'move_in',
    sha256: 'aa'.repeat(32),
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const b = {
    _id: '1',
    kind: 'move_out',
    sha256: 'bb'.repeat(32),
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const c = {
    _id: '3',
    kind: 'move_out',
    sha256: 'cc'.repeat(32),
    createdAt: '2026-01-02T00:00:00.000Z',
  };

  const d1 = computeEvidenceDigest([c, a, b]);
  const d2 = computeEvidenceDigest([b, c, a]);
  assert.equal(d1, d2);

  const expected = crypto
    .createHash('sha256')
    .update(`move_out:${'bb'.repeat(32)}\nmove_in:${'aa'.repeat(32)}\nmove_out:${'cc'.repeat(32)}`, 'utf8')
    .digest('hex');
  assert.equal(d1, expected);
});

test('validateAssessmentPayload enforces schema and bounds', () => {
  assert.equal(
    validateAssessmentPayload({
      findings: [
        { area: 'Wall', description: 'Scuff marks', severity: 'low', confidence: 0.85 },
      ],
      estimatedRepairCostRange: { min: 500, max: 1500, currency: 'INR', isEstimate: true },
    }),
    true
  );

  assert.equal(
    validateAssessmentPayload({
      findings: [{ area: 'Wall', description: 'Bad', severity: 'critical', confidence: 0.5 }],
      estimatedRepairCostRange: { min: 0, max: 100 },
    }),
    false
  );

  assert.equal(
    validateAssessmentPayload({
      findings: [{ area: 'Wall', description: 'Bad', severity: 'low', confidence: 1.5 }],
      estimatedRepairCostRange: { min: 0, max: 100 },
    }),
    false
  );
});

test('parseCoinGeckoAlgoInr validates live rate payload', () => {
  assert.equal(parseCoinGeckoAlgoInr({ algorand: { inr: 14.75 } }), 14.75);
  assert.equal(parseCoinGeckoAlgoInr({ algorand: { inr: -1 } }), null);
  assert.equal(parseCoinGeckoAlgoInr({}), null);
});
