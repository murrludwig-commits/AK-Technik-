import { useEffect, useState } from "react";
import { Fingerprint, Lock } from "lucide-react";
import { useSettings } from "../../lib/settings";
import { checkPin, verifyBiometric } from "../../lib/lock";

export function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const { settings } = useSettings();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const credId = settings.security.biometricCredentialId;

  const bio = async () => {
    if (!credId) return;
    setBusy(true);
    const ok = await verifyBiometric(credId);
    setBusy(false);
    if (ok) onUnlock();
    else setError("Biometrische Prüfung nicht erfolgreich. Bitte PIN verwenden.");
  };

  useEffect(() => {
    if (credId) void bio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await checkPin(pin);
    setBusy(false);
    if (ok) onUnlock();
    else {
      setError("PIN/Passwort falsch.");
      setPin("");
    }
  };

  return (
    <div className="flex h-full items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-brand-900 p-6">
      <form onSubmit={submit} className="w-full max-w-sm rounded-3xl border border-white/10 bg-white/5 p-8 text-center text-white backdrop-blur">
        <img src="./icon.svg" alt="" className="mx-auto mb-4 size-16 rounded-2xl" />
        <h1 className="text-xl font-semibold">AK Technik Plan ist gesperrt</h1>
        <p className="mt-1 text-sm text-white/60">Nur für den Eigentümer.</p>
        {settings.security.pinHash && (
          <input
            autoFocus
            type="password"
            inputMode="text"
            className="mt-6 w-full rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-center tracking-widest outline-none focus:border-brand-400"
            placeholder="PIN oder Passwort"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
          />
        )}
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
        <div className="mt-5 flex flex-col gap-2">
          {settings.security.pinHash && (
            <button className="btn bg-white text-navy-900 hover:bg-white/90" disabled={busy || !pin}>
              <Lock size={16} /> Entsperren
            </button>
          )}
          {credId && (
            <button type="button" onClick={bio} className="btn border border-white/20 text-white hover:bg-white/10" disabled={busy}>
              <Fingerprint size={16} /> Face ID / Fingerabdruck / Windows Hello
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
