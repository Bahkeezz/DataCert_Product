import "./globals.css";
import Navbar from "../components/Navbar";
import PageContainer from "../components/PageContainer";

export const metadata = {
  title: "DataCert | Survey Data Quality Assurance",
  description:
    "Automated pre-deployment form auditing, six-dimension DQA readiness scoring, and agent payment clearance for Extension Africa.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skip-link no-print">
          Skip to main content
        </a>
        <Navbar />
        <PageContainer>{children}</PageContainer>
      </body>
    </html>
  );
}
