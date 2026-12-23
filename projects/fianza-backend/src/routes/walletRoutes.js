const express = require('express');
const {
  createChallenge,
  linkWallet,
  unlinkWallet,
} = require('../controllers/walletController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect);
router.post('/challenge', createChallenge);
router.post('/link', linkWallet);
router.delete('/', unlinkWallet);

module.exports = router;
