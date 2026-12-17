import { MongoClient } from 'mongodb';
import { config } from './config.js';
import { log } from './logger.js';

let client;
export const db = {};

export async function connectDb() {
  client = new MongoClient(config.mongoUri, {
    maxPoolSize: 10,
    minPoolSize: 1,
    retryWrites: true,
    serverSelectionTimeoutMS: 15_000,
    appName: `vihanga-md-${config.serverId}`,
  });
  await client.connect();
  const d = client.db(config.dbName);
  db.users = d.collection('users');
  db.auth = d.collection('auth');
  db.servers = d.collection('servers');

  await Promise.all([
    db.users.createIndex({ owner: 1, updatedAt: 1 }),
    db.users.createIndex({ status: 1, owner: 1 }),
    db.auth.createIndex({ sid: 1, type: 1, part: 1 }),
  ]);
  log.info(`MongoDB connected (db: ${config.dbName})`);
  return d;
}

export async function closeDb() {
  try { await client?.close(); } catch {}
}
