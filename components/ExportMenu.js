"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * One "Export" button that opens a small menu of print/download actions,
 * so pages don't show three or four equal-weight export buttons in a row.
 *
 * items: [{ label, hint?, icon?: "print" | "csv" | "excel" | "copy",
 *           onSelect?: () => void, href?: string, disabled?: boolean }]
 */
function MenuIcon({ name }) {
  const props = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  if (name === "print") {
    return (
      <svg {...props}>
        <polyline points="6 9 6 2 18 2 18 9" />
        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <rect x="6" y="14" width="12" height="8" />
      </svg>
    );
  }
  if (name === "eye") {
    return (
      <svg {...props}>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  if (name === "check") {
    return (
      <svg {...props}>
        <polyline points="20 6 9 17 4 12" />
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
  if (name === "copy") {
    return (
      <svg {...props}>
        <rect x="9" y="9" width="13" height="13" rx="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </svg>
    );
  }
  if (name === "refresh") {
    return (
      <svg {...props}>
        <polyline points="23 4 23 10 17 10" />
        <polyline points="1 20 1 14 7 14" />
        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
      </svg>
    );
  }
  if (name === "settings") {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    );
  }
  if (name === "close") {
    return (
      <svg {...props}>
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    );
  }
  // csv / excel: a sheet
  return (
    <svg {...props}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="16" y2="17" />
    </svg>
  );
}

export default function ExportMenu({
  items,
  label = "Export",
  className = "",
  triggerIcon = "download", // "download" | null
  triggerClassName = "secondary-btn",
  ariaLabel,
  floating = false, // position the list on screen so table scroll areas don't clip it
  showCaret = true,
}) {
  const [open, setOpen] = useState(false);
  const [floatStyle, setFloatStyle] = useState(null);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const itemRefs = useRef([]);
  const menuId = useId();

  const enabledIndexes = items
    .map((item, i) => (item.disabled ? -1 : i))
    .filter((i) => i >= 0);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    let onScroll = null;
    let rafId = null;
    function updatePosition() {
      if (!buttonRef.current) return;
      const r = buttonRef.current.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      const menuHeight = 44 * items.length + 16;
      const openUp = r.bottom + menuHeight + 8 > window.innerHeight && r.top > menuHeight;
      setFloatStyle({
        position: "fixed",
        right: Math.max(8, window.innerWidth - r.right),
        top: openUp ? "auto" : r.bottom + 6,
        bottom: openUp ? window.innerHeight - r.top + 6 : "auto",
        maxHeight: "calc(100vh - 16px)",
        overflowY: "auto",
      });
    }
    if (floating && buttonRef.current) {
      updatePosition();
      onScroll = (e) => {
        if (e?.target && wrapRef.current?.contains(e.target)) return;
        updatePosition();
      };
      rafId = requestAnimationFrame(() => {
        window.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onScroll);
      });
    }
    // Move focus into the menu without scrolling the viewport/table
    const first = enabledIndexes[0];
    if (first !== undefined) itemRefs.current[first]?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      if (rafId) cancelAnimationFrame(rafId);
      if (onScroll) {
        window.removeEventListener("scroll", onScroll, true);
        window.removeEventListener("resize", onScroll);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function close(returnFocus = true) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function onMenuKeyDown(e) {
    const current = itemRefs.current.findIndex((el) => el === document.activeElement);
    const pos = enabledIndexes.indexOf(current);
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = enabledIndexes[(pos + 1) % enabledIndexes.length];
      itemRefs.current[next]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev =
        enabledIndexes[(pos - 1 + enabledIndexes.length) % enabledIndexes.length];
      itemRefs.current[prev]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={wrapRef} className={`export-menu no-print ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        className={`${triggerClassName} export-menu-trigger`}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {triggerIcon === "download" && (
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
        )}
        <span>{label}</span>
        {showCaret && (
          <svg
            className="export-menu-caret"
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        )}
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={ariaLabel || label}
          className={`export-menu-list ${floating ? "export-menu-list-floating" : ""}`}
          style={floating && floatStyle ? floatStyle : undefined}
          onKeyDown={onMenuKeyDown}
        >
          {items.map((item, i) => {
            const content = (
              <>
                <span className="export-menu-icon">
                  <MenuIcon name={item.icon} />
                </span>
                <span className="export-menu-text">
                  <span className="export-menu-label">{item.label}</span>
                  {item.hint && <span className="export-menu-hint">{item.hint}</span>}
                </span>
              </>
            );
            const common = {
              ref: (el) => {
                itemRefs.current[i] = el;
              },
              role: "menuitem",
              tabIndex: -1,
              className: "export-menu-item",
            };
            if (item.href && !item.disabled) {
              return (
                <a key={item.label} {...common} href={item.href} onClick={() => close(false)}>
                  {content}
                </a>
              );
            }
            return (
              <button
                key={item.label}
                {...common}
                type="button"
                disabled={item.disabled}
                aria-disabled={item.disabled || undefined}
                onClick={() => {
                  close();
                  item.onSelect?.();
                }}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
