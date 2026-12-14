import Link from "next/link";

export function NoAccess({ permission }: { permission: string }) {
  return (
    <section className="card" role="alert" style={{ maxWidth: 560 }}>
      <h1 className="page-title">Kein Zugriff</h1>
      <p className="text-soft" style={{ margin: 0 }}>
        Für diesen Bereich fehlt dir das Recht <code>{permission}</code>. Wende dich an den Owner oder einen Administrator.
      </p>
      <Link href="/" className="btn" style={{ alignSelf: "flex-start" }}>
        Zum Dashboard
      </Link>
    </section>
  );
}
