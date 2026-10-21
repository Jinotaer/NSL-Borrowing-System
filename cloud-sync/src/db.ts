import { MongoClient, type Db } from 'mongodb';
import dns from 'node:dns';
import { config } from './config';

// Some Windows/VPN setups hand Node's c-ares resolver 127.0.0.1 even though the
// Windows resolver can resolve Atlas SRV records. An explicit resolver list is
// opt-in (DNS_SERVERS=1.1.1.1,1.0.0.1) so a normal server keeps system DNS.
if (config.DNS_SERVERS.trim()) {
  dns.setServers(
    config.DNS_SERVERS.split(',')
      .map((server) => server.trim())
      .filter(Boolean),
  );
}

let client: MongoClient | null = null;
let database: Db | null = null;

export async function connectDatabase(uri = config.MONGODB_URI): Promise<Db> {
  if (database) return database;
  client = new MongoClient(uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10_000,
    retryWrites: true,
  });
  await client.connect();
  database = client.db();
  return database;
}

export function getDb(): Db {
  if (!database) throw new Error('Cloud database is not connected');
  return database;
}

export async function closeDatabase(): Promise<void> {
  if (client) await client.close();
  client = null;
  database = null;
}
