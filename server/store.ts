import fs from 'node:fs/promises';
import path from 'node:path';
import type { Feed, StoreData } from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const DEFAULT_STORE: StoreData = {
  feeds: [],
  readIds: [],
};

let writeQueue: Promise<void> = Promise.resolve();

function sanitizeStore(raw: unknown): StoreData {
  if (!raw || typeof raw !== 'object') {
    return { feeds: [], readIds: [] };
  }
  const obj = raw as Record<string, unknown>;
  const feeds = Array.isArray(obj.feeds)
    ? obj.feeds.filter(
        (f): f is Feed =>
          Boolean(f) &&
          typeof f === 'object' &&
          typeof (f as Feed).id === 'string' &&
          typeof (f as Feed).feedUrl === 'string' &&
          typeof (f as Feed).title === 'string'
      )
    : [];
  const readIds = Array.isArray(obj.readIds)
    ? Array.from(new Set(obj.readIds.filter((id): id is string => typeof id === 'string')))
    : [];
  return { feeds, readIds };
}

export async function readStore(): Promise<StoreData> {
  try {
    const raw = await fs.readFile(STORE_PATH, 'utf-8');
    return sanitizeStore(JSON.parse(raw));
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      await ensureStoreFile();
      return { feeds: [], readIds: [] };
    }
    throw err;
  }
}

async function ensureStoreFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(STORE_PATH);
  } catch {
    await fs.writeFile(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2) + '\n', 'utf-8');
  }
}

export async function updateStore<T>(
  updater: (data: StoreData) => T | Promise<T>
): Promise<{ result: T; data: StoreData }> {
  let output!: { result: T; data: StoreData };

  const run = async () => {
    const data = await readStore();
    const result = await updater(data);
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
    await fs.rename(tmpPath, STORE_PATH);
    output = { result, data };
  };

  const next = writeQueue.then(run, run);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  await next;
  return output;
}
