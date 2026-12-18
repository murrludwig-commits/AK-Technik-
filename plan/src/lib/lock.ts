// App-Sperre: PIN/Passwort und Gerätebiometrie (Face ID, Touch ID, Windows Hello) über WebAuthn.
import { bufToHex, hashPin, hexToBuf, randomBytes } from "./crypto";
import { loadSettings, saveSettings } from "./settings";

export async function biometricAvailable(): Promise<boolean> {
  try {
    return (
      typeof window !== "undefined" &&
      "PublicKeyCredential" in window &&
      (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    );
  } catch {
    return false;
  }
}

function ab(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
}

export async function registerBiometric(): Promise<void> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: ab(randomBytes(32)),
      rp: { name: "AK Technik Plan" },
      user: { id: ab(randomBytes(16)), name: "eigentuemer", displayName: "Eigentümer" },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Biometrie wurde nicht eingerichtet.");
  const s = await loadSettings();
  await saveSettings({ security: { ...s.security, biometricCredentialId: bufToHex(cred.rawId) } });
}

/**
 * Prüft die Biometrie lokal. Hinweis: Ohne Server wird nur geprüft, dass das Gerät den Benutzer
 * erfolgreich verifiziert hat (Face ID / Fingerabdruck / Windows Hello) – das genügt als App-Sperre.
 */
export async function verifyBiometric(credentialIdHex: string): Promise<boolean> {
  try {
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: ab(randomBytes(32)),
        allowCredentials: [{ type: "public-key", id: ab(hexToBuf(credentialIdHex)), transports: ["internal"] }],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    return !!res;
  } catch {
    return false;
  }
}

export async function setPin(pin: string): Promise<void> {
  const { hash, salt } = await hashPin(pin);
  const s = await loadSettings();
  await saveSettings({ security: { ...s.security, pinHash: hash, pinSalt: salt, lockEnabled: true } });
}

export async function checkPin(pin: string): Promise<boolean> {
  const s = await loadSettings();
  if (!s.security.pinHash || !s.security.pinSalt) return false;
  const { hash } = await hashPin(pin, s.security.pinSalt);
  return hash === s.security.pinHash;
}
