// Verschlüsselung mit der Web Crypto API (AES-GCM, PBKDF2, SHA-256).
import { db } from "./db";

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBuf(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
}

export function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export function bufToHex(buf: ArrayBuffer | Uint8Array): string {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function hexToBuf(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const u = typeof data === "string" ? enc.encode(data) : data;
  return bufToHex(await crypto.subtle.digest("SHA-256", toBuf(u)));
}

/**
 * Geräteschlüssel: nicht exportierbarer AES-Schlüssel, der nur in IndexedDB dieses Browsers liegt.
 * Damit werden API-Schlüssel verschlüsselt abgelegt. Der Schlüssel selbst kann per JavaScript
 * nicht ausgelesen werden.
 */
async function deviceKey(): Promise<CryptoKey> {
  const row = await db.kv.get("deviceKey");
  if (row?.value) return row.value as CryptoKey;
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await db.kv.put({ key: "deviceKey", value: key });
  return key;
}

export async function saveSecret(id: string, value: string): Promise<void> {
  const key = await deviceKey();
  const iv = randomBytes(12);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv: toBuf(iv) }, key, enc.encode(value));
  await db.secrets.put({ id, iv: toBuf(iv), data });
}

export async function loadSecret(id: string): Promise<string | null> {
  const row = await db.secrets.get(id);
  if (!row) return null;
  try {
    const key = await deviceKey();
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: row.iv }, key, row.data);
    return dec.decode(plain);
  } catch {
    return null;
  }
}

export async function deleteSecret(id: string): Promise<void> {
  await db.secrets.delete(id);
}

export async function hasSecret(id: string): Promise<boolean> {
  return (await db.secrets.get(id)) !== undefined;
}

async function passwordKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: toBuf(salt), iterations: 310_000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Verschlüsselt Daten mit einem Passwort. Ausgabe: salt(16) | iv(12) | Chiffrat */
export async function encryptWithPassword(data: Uint8Array, password: string): Promise<Uint8Array> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await passwordKey(password, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: toBuf(iv) }, key, toBuf(data)));
  const out = new Uint8Array(16 + 12 + ct.length);
  out.set(salt, 0);
  out.set(iv, 16);
  out.set(ct, 28);
  return out;
}

export async function decryptWithPassword(data: Uint8Array, password: string): Promise<Uint8Array> {
  const salt = data.slice(0, 16);
  const iv = data.slice(16, 28);
  const ct = data.slice(28);
  const key = await passwordKey(password, salt);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: toBuf(iv) }, key, toBuf(ct)));
}

export async function hashPin(pin: string, saltHex?: string): Promise<{ hash: string; salt: string }> {
  const salt = saltHex ? hexToBuf(saltHex) : randomBytes(16);
  const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: toBuf(salt), iterations: 310_000, hash: "SHA-256" },
    base,
    256,
  );
  return { hash: bufToHex(bits), salt: bufToHex(salt) };
}
