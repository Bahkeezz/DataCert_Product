import Link from "next/link";

const STEPS = [
  {
    hue: "form",
    step: "Step 1",
    title: "Check your form",
    description:
      "Upload your draft KoboToolbox, Google or Zoho form. We spot missing questions, weak rules and GPS gaps before agents go to the field.",
  },
  {
    hue: "score",
    step: "Step 2",
    title: "Score your data",
    description:
      "Connect a live form, sheet or database, or upload a CSV/Excel file. Get one quality score and a list of every row that needs fixing.",
  },
  {
    hue: "pay",
    step: "Step 3",
    title: "Approve payments",
    description:
      "Send the list of passed agents to Operations, then Finance, with one link. Everyone signs off in the same place.",
  },
];

const CHECKS = [
  { name: "Complete", help: "No missing answers" },
  { name: "Accurate", help: "Values make sense" },
  { name: "Consistent", help: "Answers agree" },
  { name: "Valid", help: "Right formats" },
  { name: "On time", help: "Collected when expected" },
  { name: "Genuine", help: "No duplicates or fakes" },
];

const PREVIEW_AGENTS = [
  { id: "FBA-014", score: "99.2%", tone: "pass", label: "Passed" },
  { id: "FBA-022", score: "91.5%", tone: "warn", label: "Needs review" },
  { id: "FBA-031", score: "72.0%", tone: "fail", label: "Fix in field" },
];

export default function WelcomeLanding() {
  return (
    <main id="main-content" className="welcome-shell" tabIndex={-1}>
      <section className="welcome-hero-v2" aria-labelledby="welcome-heading">
        <div className="welcome-hero-copy">
          <span className="welcome-kicker">For M&amp;E and field teams</span>
          <h1 id="welcome-heading" className="welcome-title">
            Trust your survey data{" "}
            <span className="welcome-title-accent">before you pay for it.</span>
          </h1>
          <p className="welcome-subtitle">
            DataCert checks field survey data for errors, shows each agent
            exactly what to fix, and gets payments approved by Operations and
            Finance, all in one place.
          </p>

          <div className="welcome-actions">
            <Link href="/signup" className="welcome-btn-primary">
              Get started free
              <span aria-hidden="true">→</span>
            </Link>
            <Link href="/login" className="welcome-btn-secondary">
              I already have an account
            </Link>
          </div>
        </div>

        <div className="welcome-preview" aria-hidden="true">
          <div className="welcome-preview-head">
            <span className="welcome-preview-label">Quality score</span>
            <span className="welcome-preview-pill">Passed</span>
          </div>
          <div className="welcome-preview-score">
            97.4<span>%</span>
          </div>
          <div className="welcome-preview-bar">
            <span style={{ width: "97.4%" }} />
          </div>
          <ul className="welcome-preview-list">
            {PREVIEW_AGENTS.map((a) => (
              <li key={a.id}>
                <span className="welcome-preview-agent">{a.id}</span>
                <span className="welcome-preview-agent-score">{a.score}</span>
                <span className={`welcome-preview-tag tone-${a.tone}`}>
                  {a.label}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="welcome-steps" aria-labelledby="how-heading">
        <h2 id="how-heading" className="welcome-section-title">
          How it works
        </h2>
        <div className="welcome-features-grid">
          {STEPS.map((s) => (
            <article key={s.title} className={`welcome-feature-card hue-${s.hue}`}>
              <span className="welcome-step-badge">{s.step}</span>
              <h3 className="welcome-feature-title">{s.title}</h3>
              <p className="welcome-feature-desc">{s.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="welcome-checks" aria-labelledby="checks-heading">
        <h2 id="checks-heading" className="welcome-section-title">
          Six things we check in every dataset
        </h2>
        <ul className="welcome-check-grid">
          {CHECKS.map((c) => (
            <li key={c.name} className="welcome-check-item">
              <span className="welcome-check-tick" aria-hidden="true">✓</span>
              <span>
                <strong>{c.name}</strong>
                <span className="welcome-check-help">{c.help}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
