"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Navbar from "./Navbar";

// Quality score is not in the menu: it opens from a check.
const NAV_ITEMS = [
  { href: "/", label: "Home", icon: "home", hue: "score" },
  { href: "/form-checker", label: "Check a form", icon: "clipboard", hue: "form", badge: "pendingForms", unit: "pending" },
  { href: "/check-data", label: "Check data", icon: "upload", hue: "upload", also: ["/dqa-score"], badge: "liveSources", unit: "active" },
  { href: "/clearance", label: "Approve payments", icon: "card", hue: "pay", badge: "readyAgents", unit: "ready" },
  { href: "/history", label: "Past checks", icon: "history", hue: "history" },
];

const AUTH_ROUTES = ["/login", "/signup", "/forgot-password", "/reset-password"];

const PROTECTED_PREFIXES = [
  "/account",
  "/check-data",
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

  if (name === "home") {
    return (
      <svg {...props}>
        <path d="M3 10.5L12 3l9 7.5" />
        <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
      </svg>
    );
  }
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
  if (name === "card") {
    return (
      <svg {...props}>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <line x1="3" y1="10" x2="21" y2="10" />
      </svg>
    );
  }
  if (name === "history") {
    return (
      <svg {...props}>
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
        <polyline points="3 3 3 8 8 8" />
        <polyline points="12 7 12 12 15 14" />
      </svg>
    );
  }
  if (name === "gear") {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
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
  const [counts, setCounts] = useState(null);

  const isAuthRoute = AUTH_ROUTES.some((route) => pathname.startsWith(route));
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

  // Small numbers beside menu items (forms to fix, live sources, agents ready).
  const signedIn = Boolean(user);
  useEffect(() => {
    if (!signedIn || isAuthRoute || isApprovalRoute) return;
    let cancelled = false;
    function fetchCounts() {
      fetch("/api/home?counts=1", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => !cancelled && d?.counts && setCounts(d.counts))
        .catch(() => {});
    }
    fetchCounts();
    window.addEventListener("datacert-runs-updated", fetchCounts);
    return () => {
      cancelled = true;
      window.removeEventListener("datacert-runs-updated", fetchCounts);
    };
  }, [pathname, signedIn, isAuthRoute, isApprovalRoute]);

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
      item.href === "/"
        ? pathname === "/"
        : [item.href, ...(item.also || [])].some(
            (href) => pathname === href || pathname.startsWith(`${href}/`)
          );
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
        {item.badge && counts?.[item.badge] > 0 && (
          <span className="sidebar-badge">
            {counts[item.badge]} {item.unit}
          </span>
        )}
      </Link>
    );
  }

  const sidebarBody = (
    <div className="sidebar-inner">
      <div className="sidebar-brand">
        <Link href="/" className="brand-link" onClick={() => setDrawerOpen(false)}>
          <img src="/logo-light.svg" alt="DataCert" className="brand-logo" />
        </Link>
      </div>

      <nav className="sidebar-nav" aria-label="Workspace navigation">
        {NAV_ITEMS.map(renderNavLink)}
      </nav>

      <div className="sidebar-footer">
        <Link
          href="/account"
          className={`sidebar-user-row sidebar-user-link ${
            pathname.startsWith("/account") ? "sidebar-user-active" : ""
          }`}
          aria-current={pathname.startsWith("/account") ? "page" : undefined}
          onClick={() => setDrawerOpen(false)}
        >
          <div className="sidebar-avatar" aria-hidden="true">
            {initials}
            <span className="sidebar-avatar-dot" />
          </div>
          <div className="sidebar-user-meta">
            <span className="sidebar-user-name">{user.name}</span>
            <span className="sidebar-user-email" title={user.email}>
              {user.email}
            </span>
          </div>
          <span className="sidebar-user-gear" aria-label="Account settings">
            <NavIcon name="gear" />
          </span>
        </Link>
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
