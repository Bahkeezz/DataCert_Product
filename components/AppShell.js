"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Navbar from "./Navbar";

// Ordered the way the work actually happens: check the form, collect data,
// score it, then get agents paid. Each area has its own colour (see --hue-*).
const WORKSPACE_NAV_ITEMS = [
  { href: "/form-checker", label: "Check a Form", icon: "clipboard", hue: "form" },
  { href: "/", label: "Upload Data", icon: "upload", hue: "upload" },
  { href: "/dqa-score", label: "Quality Score", icon: "gauge", hue: "score" },
  { href: "/clearance", label: "Approve Payments", icon: "shield", hue: "pay" },
];

const RECORD_NAV_ITEMS = [
  { href: "/history", label: "Past Checks", icon: "clock", hue: "history" },
];

const PROTECTED_PREFIXES = [
  "/dqa-score",
  "/form-checker",
  "/clearance",
  "/history",
];

function NavIcon({ name }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };

  if (name === "clipboard") {
    return (
      <svg {...props}>
        <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
        <rect x="9" y="3" width="6" height="4" rx="1" />
        <path d="M9 14l2 2 4-4" />
      </svg>
    );
  }
  if (name === "upload") {
    return (
      <svg {...props}>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="17 8 12 3 7 8" />
        <line x1="12" y1="3" x2="12" y2="15" />
      </svg>
    );
  }
  if (name === "gauge") {
    return (
      <svg {...props}>
        <path d="M12 14l4-4" />
        <path d="M3.34 19a10 10 0 1 1 17.32 0" />
      </svg>
    );
  }
  if (name === "shield") {
    return (
      <svg {...props}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="M9 12l2 2 4-4" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15 14" />
    </svg>
  );
}

function getInitials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "ME";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function AppShell({ initialUser = null, children }) {
  const pathname = usePathname() || "/";
  const [user, setUser] = useState(initialUser);
  const [isLoaded, setIsLoaded] = useState(true);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isAuthRoute =
    pathname.startsWith("/login") || pathname.startsWith("/signup");
  const isApprovalRoute = pathname.startsWith("/approval");
  const isProtectedRoute = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (isAuthRoute) {
      return;
    }

    let cancelled = false;
    async function syncSession() {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          setUser(data.user || null);
        } else {
          setUser(null);
          if (res.status === 401 && isProtectedRoute) {
            window.location.assign("/login");
            return;
          }
        }
      } catch {
        // Retain prior session state on transient network errors
      } finally {
        if (!cancelled) setIsLoaded(true);
      }
    }

    syncSession();
    return () => {
      cancelled = true;
    };
  }, [pathname, isAuthRoute, isProtectedRoute]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/");
    }
  }

  // Split-screen Auth (/login, /signup) handles its own layout
  if (isAuthRoute) {
    return <>{children}</>;
  }

  // Signed-out Welcome (/) and external Approval (/approval/[token]) keep a clean topbar without sidebar
  const showSidebarShell = Boolean(user) && !isApprovalRoute;

  if (!showSidebarShell) {
    return (
      <>
        <Navbar
          user={user}
          isLoaded={isLoaded}
          isSigningOut={isSigningOut}
          onSignOut={handleSignOut}
        />
        <div className="page-container">{children}</div>
      </>
    );
  }

  const initials = getInitials(user?.name);

  function renderNavLink(item) {
    const isActive =
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        className={`sidebar-link sidebar-hue-${item.hue} ${
          isActive ? "sidebar-link-active" : ""
        }`}
        aria-current={isActive ? "page" : undefined}
        onClick={() => setDrawerOpen(false)}
      >
        <span className="sidebar-icon-chip">
          <NavIcon name={item.icon} />
        </span>
        <span className="sidebar-link-label">{item.label}</span>
      </Link>
    );
  }

  const sidebarBody = (
    <div className="sidebar-inner">
      <div className="sidebar-brand">
        <Link href="/" className="brand-link" onClick={() => setDrawerOpen(false)}>
          <img src="/logo-light.svg" alt="DataCert" className="brand-logo" />
        </Link>
        <span className="sidebar-env-tag">Data quality workspace</span>
      </div>

      <nav className="sidebar-nav" aria-label="Workspace navigation">
        <span className="sidebar-section-label">Workflow</span>
        {WORKSPACE_NAV_ITEMS.map(renderNavLink)}
        <span className="sidebar-section-label">Records</span>
        {RECORD_NAV_ITEMS.map(renderNavLink)}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-user-row">
          <div className="sidebar-avatar" aria-hidden="true">
            {initials}
          </div>
          <div className="sidebar-user-meta">
            <span className="sidebar-user-name">{user.name}</span>
            <span className="sidebar-user-email" title={user.email}>
              {user.email}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="sidebar-signout-btn"
          onClick={handleSignOut}
          disabled={isSigningOut}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          <span>{isSigningOut ? "Signing out…" : "Sign out"}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="app-shell">
      {/* Desktop Fixed Left Sidebar (>= 960px) */}
      <aside className="app-sidebar no-print" aria-label="Workspace sidebar">
        {sidebarBody}
      </aside>

      {/* Mobile Topbar & Slide-Out Drawer (< 960px) */}
      <header className="app-mobile-topbar no-print">
        <Link href="/" className="brand-link">
          <img src="/logo.svg" alt="DataCert" className="brand-logo" />
        </Link>
        <button
          type="button"
          className="mobile-menu-btn"
          aria-label={drawerOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen((prev) => !prev)}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            {drawerOpen ? (
              <>
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </>
            ) : (
              <>
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </>
            )}
          </svg>
        </button>
      </header>

      {drawerOpen && (
        <div
          className="app-drawer-backdrop no-print"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`app-mobile-drawer no-print ${
          drawerOpen ? "app-mobile-drawer-open" : ""
        }`}
        aria-label="Mobile navigation drawer"
        aria-hidden={!drawerOpen}
      >
        {sidebarBody}
      </aside>

      <div className="app-main-canvas">
        <div className="app-canvas-inner">{children}</div>
      </div>
    </div>
  );
}
