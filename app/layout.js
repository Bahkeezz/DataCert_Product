import "./globals.css";
import { getCurrentUser } from "../lib/auth";
import AppShell from "../components/AppShell";

export const metadata = {
  title: "DataCert | Survey Data Quality Assurance",
  description:
    "Automated pre-deployment form auditing, six-dimension DQA readiness scoring, and agent payment clearance for Extension Africa.",
};

export default async function RootLayout({ children }) {
  const user = await getCurrentUser();

  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skip-link no-print">
          Skip to main content
        </a>
        <AppShell initialUser={user}>{children}</AppShell>
      </body>
    </html>
  );
}
