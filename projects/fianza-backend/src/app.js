const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const { getConfig } = require('./config/env');
const { createOriginGuard } = require('./middleware/originGuard');
const errorHandler = require('./middleware/errorHandler');
const authRoutes = require('./routes/authRoutes');
const walletRoutes = require('./routes/walletRoutes');
const agreementRoutes = require('./routes/agreementRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const rateRoutes = require('./routes/rateRoutes');

function createApp() {
  const config = getConfig();
  const app = express();

  app.set('trust proxy', config.trustProxy);
  app.use(helmet());

  const allowSet = new Set(config.corsOrigins);
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowSet.has(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
      message: { message: 'Too many requests, please try again later' },
    })
  );

  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());
  app.use(createOriginGuard(config.corsOrigins));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', message: 'Fianza backend is running' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/wallet', walletRoutes);
  app.use('/api/agreements', agreementRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api/rates', rateRoutes);

  app.use((req, res) => {
    res.status(404).json({ message: 'Not found' });
  });

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
