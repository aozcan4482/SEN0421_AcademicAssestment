'use strict';

/**
 * Test configuration. Values already set in the environment (CI) or in
 * backend/.env win; these defaults only fill the gaps.
 * CATS is always mocked in tests: no real credentials are ever used.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

process.env.NODE_ENV = 'test';
process.env.CATS_MODE = 'mock';
process.env.CATS_MOCK_PASSWORD = 'test-cats-password';
process.env.JWT_SECRET ||= 'test-only-secret-0123456789abcdef0123456789abcdef';
process.env.LOGIN_RATE_LIMIT ||= '1000';
// Uploaded files written by tests go to a temporary folder, never the real one.
process.env.UPLOAD_DIR = path.join(require('os').tmpdir(), 'aams-test-uploads');
process.env.DB_HOST ||= 'localhost';
process.env.DB_NAME ||= 'academic_assessment';
process.env.DB_USER ||= 'aams_app';
process.env.DB_PASSWORD ||= 'not-used-by-unit-tests';
// Question generation always uses the built-in generator in tests: no
// network calls and no API keys, whatever backend/.env contains.
process.env.AI_PROVIDER = 'mock';
process.env.AI_MODEL = '';
process.env.AI_API_KEY = '';
process.env.AI_BASE_URL = '';
