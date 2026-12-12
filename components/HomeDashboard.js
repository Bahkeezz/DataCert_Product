"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

function greeting(name) {
  const hour = new Date().getHours();
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = String(name || "").trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

// Small drawings for each step, in brand colours.
function FormArt() {
  return (
    <svg viewBox="0 0 160 110" aria-hidden="true">
      <rect x="44" y="10" width="72" height="92" rx="8" fill="#FFFFFF" stroke="#C3DFCD" strokeWidth="2" />
      <rect x="64" y="4" width="32" height="12" rx="4" fill="#206542" />
      {[34, 56, 78].map((y, i) => (
        <g key={y}>
          <rect x="56" y={y - 7} width="14" height="14" rx="3" fill={i < 2 ? "#206542" : "#FFFFFF"} stroke="#206542" strokeWidth="2" />
          {i < 2 && <path d={`M59 ${y} l3 3 l6 -6`} stroke="#FFFFFF" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
          <rect x="78" y={y - 4} width={i === 1 ? 22 : 28} height="8" rx="4" fill="#E1EFE6" />
        </g>
      ))}
      <circle cx="122" cy="84" r="14" fill="#B3C03E" />
      <path d="M115 84 l5 5 l9 -9" stroke="#FFFFFF" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DataArt() {
  return (
    <svg viewBox="0 0 160 110" aria-hidden="true">
      <rect x="22" y="14" width="96" height="78" rx="8" fill="#FFFFFF" stroke="#C3DFCD" strokeWidth="2" />
      <rect x="22" y="14" width="96" height="16" rx="8" fill="#206542" />
      <rect x="22" y="22" width="96" height="8" fill="#206542" />
      {[42, 58, 74].map((y) =>
        [32, 62, 92].map((x) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="20" height="8" rx="4" fill={x === 62 && y === 58 ? "#F5C2C2" : "#E1EFE6"} />
        ))
      )}
      <circle cx="112" cy="70" r="20" fill="#FFFFFF" fillOpacity="0.85" stroke="#B3C03E" strokeWidth="5" />
      <line x1="126" y1="84" x2="140" y2="98" stroke="#B3C03E" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

function PayArt() {
  return (
    <svg viewBox="0 0 160 110" aria-hidden="true">
      <rect x="24" y="30" width="98" height="60" rx="8" fill="#206542" />
      <rect x="24" y="44" width="98" height="10" fill="#184D32" />
      <rect x="34" y="66" width="30" height="8" rx="4" fill="#8FC2A3" />
      <rect x="70" y="66" width="18" height="8" rx="4" fill="#8FC2A3" />
      <rect x="44" y="18" width="98" height="60" rx="8" fill="#FFFFFF" stroke="#C3DFCD" strokeWidth="2" />
      <circle cx="66" cy="44" r="10" fill="#E1EFE6" />
      <rect x="82" y="38" width="44" height="7" rx="3.5" fill="#E1EFE6" />
      <rect x="82" y="50" width="30" height="7" rx="3.5" fill="#E1EFE6" />
      <circle cx="128" cy="80" r="16" fill="#B3C03E" />
      <path d="M120 80 l6 6 l10 -11" stroke="#FFFFFF" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const DIMENSIONS = ["Complete", "Accurate", "Consistent", "Valid", "On time", "Genuine"];

const STEPS = [
  { href: "/form-checker", title: "Check a form", Art: FormArt },
  { href: "/check-data", title: "Check data", Art: DataArt },
  { href: "/clearance", title: "Approve payments", Art: PayArt },
];

const HEADLINE = "Check the data. Fix the errors. Pay the right agents.";
const LINE =
  "DataCert scores every survey row, tells agents what to correct, and shows which agents are ready to be paid.";

function ScoreCard() {
  return (
    <div className="auth-preview-card" aria-hidden="true">
      <div className="auth-preview-top">
        <span className="auth-preview-label">Quality score</span>
        <span className="auth-preview-badge">Passed</span>
      </div>
      <div className="auth-preview-metric tabular-nums">97.4%</div>
      <div className="auth-preview-chips">
        {DIMENSIONS.map((d) => (
          <span key={d} className="auth-preview-chip">{d}</span>
        ))}
      </div>
    </div>
  );
}

function Tiles({ className = "home-steps" }) {
  return (
    <ol className={className}>
      {STEPS.map(({ href, title, Art }, i) => (
        <li key={href} className="home-step">
          <Link href={href} className="home-tile">
            <span className="home-tile-art">
              <Art />
            </span>
            <span className="home-tile-foot">
              <span className="home-tile-num">{i + 1}</span>
              <span className="home-tile-title">{title}</span>
              <span className="home-tile-arrow" aria-hidden="true">›</span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

function Home({ hello }) {
  return (
    <div className="home-page">
      <section className="home-hero" aria-labelledby="home-hero-title">
        <div>
          <span className="home-hello">{hello}</span>
          <h1 id="home-hero-title" className="home-hero-title">{HEADLINE}</h1>
          <p className="home-hero-text">{LINE}</p>
        </div>
        <ScoreCard />
      </section>
      <h2 className="home-ask">What would you like to do today?</h2>
      <Tiles />
    </div>
  );
}

export default function HomeDashboard({ userName = "" }) {
  const [hello, setHello] = useState("Welcome");

  useEffect(() => {
    setHello(greeting(userName));
  }, [userName]);

  return <Home hello={hello} />;
}
