/**
 * The API key never lives in the code or on a server: it is entered on the device and stored
 * there, encrypted with AES-GCM. The AES key is a NON-EXTRACTABLE WebCrypto key kept in IndexedDB –
 * scripts can use it, but nobody can read its bytes. "Nur diese Sitzung" keeps it in memory only.
 */
import type { Access } from './types';

const DB = 'ak-info-schluessel';
const STORE = 'secrets';
let session: Access | null = null;

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}
const get = <T>(k: string) => idb<T | undefined>('readonly', (s) => s.get(k));
const put = (k: string, v: unknown) => idb('readwrite', (s) => s.put(v, k));
const del = (k: string) => idb('readwrite', (s) => s.delete(k));

async function aesKey(): Promise<CryptoKey> {
  const existing = await get<CryptoKey>('aes');
  if (existing) return existing;
  const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await put('aes', k);
  return k;
}

export async function saveAccess(a: Access, remember: boolean) {
  session = a;
  if (!remember) return void (await del('access'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(), new TextEncoder().encode(JSON.stringify(a)));
  await put('access', { iv, data });
}

export async function loadAccess(): Promise<Access | null> {
  if (session) return session;
  try {
    const stored = await get<{ iv: Uint8Array; data: ArrayBuffer }>('access');
    if (!stored) return null;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: stored.iv as BufferSource }, await aesKey(), stored.data);
    session = JSON.parse(new TextDecoder().decode(plain)) as Access;
    return session;
  } catch {
    return null;
  }
}

export async function isStored() {
  return !!(await get('access').catch(() => null));
}

export async function forgetAccess() {
  session = null;
  await del('access');
}

/** only start and end – never the whole key */
export const mask = (k: string) => (k.length > 14 ? `${k.slice(0, 6)}…${k.slice(-4)}` : '••••');
