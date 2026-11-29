import Link from "next/link";

export default function NotFound() {
  return (
    <main className="vs-container" style={{ paddingTop: 64 }}>
      <div className="vs-card" style={{ maxWidth: 480, margin: "0 auto" }}>
        <h1 className="vs-title">404 — Page Not Found</h1>
        <p className="vs-section-sub" style={{ marginTop: 8 }}>
          The requested VayuSetu route does not exist.
        </p>
        <div style={{ marginTop: 16 }}>
          <Link href="/" className="vs-btn vs-btn-crimson" style={{ textDecoration: "none" }}>
            Return to Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
