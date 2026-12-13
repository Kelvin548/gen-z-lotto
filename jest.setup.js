// jest.setup.js
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '.env') });

// Never let Jest E2E tests wipe a remote/production DATABASE_URL from .env
const testDbUrl =
  process.env.TEST_DATABASE_URL || 'mysql://root:@localhost:3306/gen_z_lotto_test';
process.env.DATABASE_URL = testDbUrl.startsWith('mysql://')
  ? testDbUrl
  : `mysql://${testDbUrl}`;

jest.setTimeout(15000);