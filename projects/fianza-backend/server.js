require('dotenv').config();
const mongoose = require('mongoose');
const { getConfig } = require('./src/config/env');
const { connectDB } = require('./src/config/db');
const { createApp } = require('./src/app');

const startServer = async () => {
  const config = getConfig();
  await connectDB(config.mongoUri);
  console.log('MongoDB connected successfully');

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Server running on http://localhost:${config.port}`);
  });

  const shutdown = (signal) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      try {
        await mongoose.connection.close();
      } finally {
        process.exit(0);
      }
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

startServer().catch((error) => {
  console.error('Startup failed:', error.message);
  process.exit(1);
});
