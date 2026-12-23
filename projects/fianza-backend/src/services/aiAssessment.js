const crypto = require('crypto');
const { GoogleGenAI } = require('@google/genai');
const { getConfig } = require('../config/env');
const AppError = require('../utils/AppError');

const ADVISORY_DISCLAIMER =
  'Advisory only: AI damage assessment is informational, cannot move funds, and does not override on-chain escrow rules.';

const SEVERITIES = new Set(['low', 'medium', 'high']);

function validateAssessmentPayload(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return false;
  }
  if (!Array.isArray(data.findings)) {
    return false;
  }
  for (const f of data.findings) {
    if (
      !f ||
      typeof f.area !== 'string' ||
      !f.area.trim() ||
      typeof f.description !== 'string' ||
      !f.description.trim() ||
      !SEVERITIES.has(f.severity) ||
      typeof f.confidence !== 'number' ||
      !Number.isFinite(f.confidence) ||
      f.confidence < 0 ||
      f.confidence > 1
    ) {
      return false;
    }
  }
  const range = data.estimatedRepairCostRange;
  if (
    !range ||
    typeof range !== 'object' ||
    typeof range.min !== 'number' ||
    typeof range.max !== 'number' ||
    !Number.isFinite(range.min) ||
    !Number.isFinite(range.max) ||
    range.min < 0 ||
    range.max < range.min
  ) {
    return false;
  }
  return true;
}

async function fetchAndVerifyImage(evidence) {
  const res = await fetch(evidence.url);
  if (!res.ok) {
    throw new AppError(502, 'Failed to download stored evidence image');
  }
  const arrayBuf = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  const actualSha = crypto.createHash('sha256').update(buffer).digest('hex');
  if (actualSha !== evidence.sha256) {
    throw new AppError(409, 'Evidence integrity check failed (SHA-256 mismatch)');
  }
  return {
    inlineData: {
      data: buffer.toString('base64'),
      mimeType: evidence.mimeType,
    },
  };
}

async function generateDamageAssessment(evidences) {
  const config = getConfig();
  if (!config.ai.geminiApiKey) {
    throw new AppError(503, 'AI assessment not configured');
  }

  const verifiedParts = [];
  for (const ev of evidences.slice(0, 12)) {
    const label = `[${ev.kind}] sha256=${ev.sha256}`;
    verifiedParts.push({ text: label });
    verifiedParts.push(await fetchAndVerifyImage(ev));
  }

  const prompt = [
    'Compare the move_in and move_out property photos and produce an advisory damage assessment.',
    'Return ONLY valid JSON matching this exact shape:',
    '{"findings":[{"area":"string","description":"string","severity":"low|medium|high","confidence":0.0}],"estimatedRepairCostRange":{"min":0,"max":0,"currency":"INR","isEstimate":true}}',
  ].join(' ');

  const ai = new GoogleGenAI({ apiKey: config.ai.geminiApiKey });
  const contents = [{ role: 'user', parts: [{ text: prompt }, ...verifiedParts] }];

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await ai.models.generateContent({
        model: config.ai.model,
        contents,
        config: { responseMimeType: 'application/json' },
      });
      const rawText = response.text || '';
      const parsed = JSON.parse(rawText);
      if (!validateAssessmentPayload(parsed)) {
        throw new Error('Schema validation failed');
      }
      return {
        findings: parsed.findings,
        estimatedRepairCostRange: {
          min: parsed.estimatedRepairCostRange.min,
          max: parsed.estimatedRepairCostRange.max,
          currency: 'INR',
          isEstimate: true,
        },
        modelName: config.ai.model,
        disclaimer: ADVISORY_DISCLAIMER,
      };
    } catch (err) {
      lastErr = err;
    }
  }

  throw new AppError(
    502,
    `AI assessment returned invalid output${lastErr ? '' : ''}`
  );
}

module.exports = {
  ADVISORY_DISCLAIMER,
  validateAssessmentPayload,
  generateDamageAssessment,
};
