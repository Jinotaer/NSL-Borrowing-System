"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.connectDatabase = connectDatabase;
exports.getDb = getDb;
exports.closeDatabase = closeDatabase;
const mongodb_1 = require("mongodb");
const node_dns_1 = __importDefault(require("node:dns"));
const config_1 = require("./config");
// Some Windows/VPN setups hand Node's c-ares resolver 127.0.0.1 even though the
// Windows resolver can resolve Atlas SRV records. An explicit resolver list is
// opt-in (DNS_SERVERS=1.1.1.1,1.0.0.1) so a normal server keeps system DNS.
if (config_1.config.DNS_SERVERS.trim()) {
    node_dns_1.default.setServers(config_1.config.DNS_SERVERS.split(',')
        .map((server) => server.trim())
        .filter(Boolean));
}
let client = null;
let database = null;
async function connectDatabase(uri = config_1.config.MONGODB_URI) {
    if (database)
        return database;
    client = new mongodb_1.MongoClient(uri, {
        maxPoolSize: 20,
        serverSelectionTimeoutMS: 10_000,
        retryWrites: true,
    });
    await client.connect();
    database = client.db();
    return database;
}
function getDb() {
    if (!database)
        throw new Error('Cloud database is not connected');
    return database;
}
async function closeDatabase() {
    if (client)
        await client.close();
    client = null;
    database = null;
}
//# sourceMappingURL=db.js.map