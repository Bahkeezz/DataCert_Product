import { Montserrat } from "next/font/google";
import "./globals.css";
import { getCurrentUser } from "../lib/auth";
import AppShell from "../components/AppShell";

const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-montserrat",
  display: "swap",
});

export const metadata = {
  title: "DataCert | Survey Data Quality Assurance",
  description:
    "Automated pre-deployment form auditing, six-dimension DQA readiness scoring, and agent payment approval.",
};

export default async function RootLayout({ children }) {
  const user = await getCurrentUser();

  return (
    <html lang="en" className={montserrat.variable}>
      <body>
        <a href="#main-content" className="skip-link no-print">
          Skip to main content
        </a>
        <AppShell initialUser={user}>{children}</AppShell>
      </body>
    </html>
  );
}
