"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="card" role="alert" style={{ maxWidth: 520 }}>
      <h1 className="page-title">Etwas ist schiefgelaufen</h1>
      <p className="text-soft" style={{ margin: 0 }}>
        Der Fehler wurde erkannt. Bitte versuche es noch einmal.
      </p>
      <button type="button" className="btn btn--primary" style={{ alignSelf: "flex-start" }} onClick={reset}>
        Erneut versuchen
      </button>
    </section>
  );
}
