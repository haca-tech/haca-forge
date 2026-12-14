import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';
import { TEST_DB_URI } from './test/helpers/testDb.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /.*\/profile\.model\.js$/,
        replacement: path.resolve(__dirname, 'test/fixtures/profile.mock.js'),
      },
    ],
  },
  test: {
    environment: 'node',
    globals: true,
    testTimeout: 15000,
    fileParallelism: false,
    // Opt-in clock shift (CLOCK_SHIFT_DAYS) to check for tests tied to today's real date.
    setupFiles: ['./test/helpers/clockShift.js'],
    // Once per run, before any file: empty the local test database (a stopped run leaves data behind).
    globalSetup: ['./test/helpers/globalSetup.js'],
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: TEST_DB_URI,
      // Test-only signing secrets, so a fresh checkout runs without a .env. They sign tokens
      // for the test database only and are never used anywhere else.
      JWT_SECRET: 'test-only-jwt-secret-not-for-any-real-environment-0001',
      JWT_REFRESH_SECRET: 'test-only-refresh-secret-not-for-any-real-environment-0001',
      // Tests never reach a real Bunny account, whatever apps/api/.env says: local storage, and the
      // Bunny settings blanked (dotenv does not override values already set here). Bunny tests
      // build their own driver against a mock server (test/helpers/mockBunny.js).
      STORAGE_DRIVER: 'local',
      BUNNY_STORAGE_ZONE: '',
      BUNNY_STORAGE_HOST: '',
      BUNNY_STORAGE_KEY: '',
      BUNNY_CDN_URL: '',
      BUNNY_TOKEN_KEY: '',
      // Tests never send real email, whatever apps/api/.env says: the console driver, and the SMTP
      // settings blanked. SMTP tests build their own driver against a mocked transport.
      EMAIL_DRIVER: 'console',
      EMAIL_FROM: 'HACA Forge <no-reply@haca-forge.test>',
      EMAIL_LOGO_URL: '',
      SMTP_HOST: '',
      SMTP_PORT: '',
      SMTP_SECURE: '',
      SMTP_USER: '',
      SMTP_PASS: '',
      PHONE_OTP_CHANNEL: 'email',
      FRONTEND_URL: 'http://localhost:5173',
      // Tests never reach Telegram, whatever apps/api/.env says: the bot off, no token, webhook mode
      // (never polling). Telegram tests mock the client and switch the bot on for themselves.
      TELEGRAM_ENABLED: 'false',
      HACA_TELEGRAM_BOT_TOKEN: '',
      HACA_TELEGRAM_BOT_USERNAME: 'HacaTestBot',
      TELEGRAM_MODE: 'webhook',
      TELEGRAM_WEBHOOK_SECRET: 'test-only-telegram-webhook-secret',
      WEB_URL: 'https://portal.haca-forge.test',
    },
  },
});
