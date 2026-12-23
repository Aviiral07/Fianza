const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');

const router = express.Router();

const CACHE_TTL_MS = 60 * 1000;
let cachedRate = null;

function parseCoinGeckoAlgoInr(payload) {
  const rate = payload && payload.algorand && payload.algorand.inr;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  return rate;
}

router.get(
  '/algo-inr',
  asyncHandler(async (req, res) => {
    const now = Date.now();
    if (cachedRate && now - cachedRate.fetchedAtMs < CACHE_TTL_MS) {
      return res.json({
        inrPerAlgo: cachedRate.inrPerAlgo,
        source: cachedRate.source,
        fetchedAt: new Date(cachedRate.fetchedAtMs).toISOString(),
        cached: true,
      });
    }

    const response = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=algorand&vs_currencies=inr',
      { headers: { Accept: 'application/json' } }
    );
    if (!response.ok) {
      throw new AppError(502, 'Failed to fetch live ALGO/INR rate');
    }

    const data = await response.json();
    const inrPerAlgo = parseCoinGeckoAlgoInr(data);
    if (inrPerAlgo === null) {
      throw new AppError(502, 'Invalid ALGO/INR rate from price feed');
    }

    cachedRate = {
      inrPerAlgo,
      source: 'coingecko',
      fetchedAtMs: now,
    };

    return res.json({
      inrPerAlgo,
      source: 'coingecko',
      fetchedAt: new Date(now).toISOString(),
      cached: false,
    });
  })
);

module.exports = router;
module.exports.parseCoinGeckoAlgoInr = parseCoinGeckoAlgoInr;
