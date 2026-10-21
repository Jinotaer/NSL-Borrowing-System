// Jest setup runs after dotenv/config. Force the test database explicitly so a
// real .env with an Atlas URI can never be dropped by a test run.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/labtrack_cloud_test';
process.env.DNS_SERVERS = '';
process.env.SYNC_JWT_SECRET = 'test-cloud-sync-secret-at-least-32-characters';
