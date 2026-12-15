import Link from "next/link";

export default function NotFound() {
  return (
    <section className="card" style={{ maxWidth: 520 }}>
      <h1 className="page-title">Seite nicht gefunden</h1>
      <p className="text-soft" style={{ margin: 0 }}>
        Diese Seite gibt es nicht – oder der Bereich ist noch im Aufbau.
      </p>
      <Link href="/" className="btn btn--primary" style={{ alignSelf: "flex-start" }}>
        Zum Dashboard
      </Link>
    </section>
  );
}
