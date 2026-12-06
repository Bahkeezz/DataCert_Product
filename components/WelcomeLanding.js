import Link from "next/link";

const FEATURES = [
  {
    number: "01",
    title: "6-Dimension DQA Audits",
    description:
      "Score survey spreadsheets and KoboToolbox exports across Completeness, Accuracy, Consistency, Validity, Timeliness, and Integrity with transparent row-level math.",
    tags: [
      "Completeness",
      "Accuracy",
      "Consistency",
      "Validity",
      "Timeliness",
      "Integrity",
    ],
  },
  {
    number: "02",
    title: "Pre-Deployment Form Checker",
    description:
      "Audit draft XLSForms, CSVs, and Excel schemas before field teams deploy. Catch missing agent IDs, broken constraints, and GPS gaps early.",
    tags: ["XLSForm", "Agent Gate", "Field Constraints"],
  },
  {
    number: "03",
    title: "3-Stage Digital Clearance",
    description:
      "Move cleanly from M&E verification to Operations approval and Finance payout readiness with archived replacements and itemized field error sheets.",
    tags: ["M&E Sign-Off", "Operations Link", "Finance Ready"],
  },
];

export default function WelcomeLanding() {
  return (
    <main id="main-content" className="welcome-shell" tabIndex={-1}>
      <section className="welcome-hero" aria-labelledby="welcome-heading">
        <span className="welcome-kicker">Extension Africa DataCert</span>
        <h1 id="welcome-heading" className="welcome-title">
          Trusted survey quality assurance for Monitoring &amp; Evaluation teams
        </h1>
        <p className="welcome-subtitle">
          Audit field survey datasets, validate pre-deployment forms, and route
          verified agent rosters through a clear M&amp;E to Operations to
          Finance digital clearance workflow.
        </p>

        <div className="welcome-actions">
          <Link href="/login" className="welcome-btn-primary">
            Sign In to Workspace
          </Link>
          <Link href="/signup" className="welcome-btn-secondary">
            Create Free Account
          </Link>
        </div>
      </section>

      <section
        className="welcome-features-grid"
        aria-label="Core DataCert workflow capabilities"
      >
        {FEATURES.map((feat) => (
          <article key={feat.number} className="welcome-feature-card">
            <div className="welcome-feature-top">
              <span className="welcome-step-badge">{feat.number}</span>
              <h2 className="welcome-feature-title">{feat.title}</h2>
            </div>
            <p className="welcome-feature-desc">{feat.description}</p>
            <div className="welcome-tag-row">
              {feat.tags.map((tag) => (
                <span key={tag} className="welcome-tag-chip">
                  {tag}
                </span>
              ))}
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
