import { NextResponse } from "next/server";
import { sql } from "../../../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../../../lib/auth";
import { isValidUuid, validateUploadedFile } from "../../../../../lib/api-guards";
import { DqaValidationError } from "../../../../../lib/dqa-engine";
import { applyCleanupRules, COLUMN_TRANSFORMS } from "../../../../../lib/data-cleanup";
import { SpreadsheetParseError } from "../../../../../lib/spreadsheet";
import { AthenaConnectorError } from "../../../../../lib/athena";
import { LiveLinkError } from "../../../../../lib/live-links";
import {
  evaluateRunRows,
  loadRunRows,
  saveRescoredRun,
  SourceNeedsInput,
} from "../../../../../lib/run-rescore";

export const dynamic = "force-dynamic";

const MAX_RULES = 5000;

function readRules(raw) {
  let list;
  try {
    list = JSON.parse(String(raw || "[]"));
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const r of list.slice(0, MAX_RULES)) {
    if (!r || typeof r.column !== "string") continue;
    const column = String(r.column).slice(0, 300);
    if (r.transform !== undefined) {
      if (COLUMN_TRANSFORMS.includes(r.transform)) out.push({ column, transform: r.transform });
      continue;
    }
    if (r.find === undefined || r.replace === undefined) continue;
    out.push({
      column,
      find: String(r.find).slice(0, 1000),
      replace: String(r.replace).slice(0, 1000),
    });
  }
  return out;
}

// Newer rules replace older ones for the same column and value (or whole-column fix).
// A value kept as it is (find === replace) stops a whole-column fix from touching it.
function mergeRules(saved, incoming) {
  const map = new Map();
  for (const r of [...saved, ...incoming]) {
    map.set(r.transform ? `${r.column}\u0000\u0001transform` : `${r.column}\u0000${r.find}`, r);
  }
  const list = Array.from(map.values());
  const transformCols = new Set(list.filter((r) => r.transform).map((r) => r.column));
  return list.filter((r) => r.transform || r.find !== r.replace || transformCols.has(r.column));
}

function toCsv(headers, rows) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [headers, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

/**
 * POST /api/dqa-runs/:id/cleanup  (multipart form)
 *   action: "apply"   save the fixes with the check and score it again
 *           "download" return a cleaned CSV copy (nothing is saved)
 *   rules:  JSON [{ column, find, replace }]
 *   file:   the original file (uploaded checks only)
 *   koboApiToken / athenaAccessKeyId / athenaSecretAccessKey / liveToken: live checks, used once
 * The original file is never changed.
 */
export async function POST(request, context) {
  try {
    const user = await getCurrentUser();
    if (!user) return unauthorizedResponse();

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid check ID." }, { status: 400 });
    }

    let form;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: "We couldn't read that request." }, { status: 400 });
    }

    const action = String(form.get("action") || "apply");
    if (!["apply", "download"].includes(action)) {
      return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
    const incoming = readRules(form.get("rules"));
    if (!incoming) {
      return NextResponse.json({ error: "The list of fixes couldn't be read." }, { status: 400 });
    }

    const runs = await sql`
      SELECT *
      FROM dqa_runs
      WHERE id = ${id}::uuid
        AND user_id = ${user.id}::uuid
      LIMIT 1
    `;
    if (runs.length === 0) {
      return NextResponse.json({ error: "Check not found." }, { status: 404 });
    }
    const run = runs[0];
    const mapping = run.column_mapping || {};

    let file = form.get("file");
    if (!file || typeof file === "string" || file.size === 0) {
      file = null;
    } else {
      const fileError = validateUploadedFile(file, "Original file");
      if (fileError) return fileError;
    }

    const source = await loadRunRows(run, {
      userId: user.id,
      file,
      secrets: {
        koboApiToken: form.get("koboApiToken"),
        athenaAccessKeyId: form.get("athenaAccessKeyId"),
        athenaSecretAccessKey: form.get("athenaSecretAccessKey"),
        liveToken: form.get("liveToken"),
      },
    });

    // Make sure it is the same data: the columns must match the check
    const savedHeaders = Array.isArray(mapping.headers) ? mapping.headers : [];
    if (savedHeaders.length > 0) {
      const have = new Set(source.rawHeaders);
      const missing = savedHeaders.filter((h) => h && !have.has(h));
      if (missing.length > 0) {
        return NextResponse.json(
          {
            error: `This doesn't look like the same file. It is missing: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}.`,
            needs: file ? "file" : undefined,
          },
          { status: 400 }
        );
      }
    }

    const savedRules = Array.isArray(mapping.cleanup_rules) ? mapping.cleanup_rules : [];
    const rules = mergeRules(savedRules, incoming);

    if (action === "download") {
      const { rows } = applyCleanupRules(source.rawHeaders, source.dataRows, rules);
      const base = String(mapping.file_name || run.project_name || "data")
        .replace(/\.(csv|xlsx|xls)$/i, "")
        .replace(/[^\w.-]+/g, "-")
        .slice(0, 80);
      return new NextResponse(toCsv(source.rawHeaders, rows), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${base}-cleaned.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const log = Array.isArray(mapping.cleanup_log) ? mapping.cleanup_log : [];
    const columns = Array.from(new Set(incoming.map((r) => r.column)));
    const entry = {
      at: new Date().toISOString(),
      by: user.name || user.email || "Unknown",
      fixes: incoming.length,
      columns,
    };

    const result = evaluateRunRows(run, source, {
      cleanupRules: rules,
      cleanupLog: [...log, entry],
    });
    // Record how many cells this round changed
    const changed = result.run.column_mapping.cleanup_applied || 0;
    result.run.column_mapping.cleanup_log[result.run.column_mapping.cleanup_log.length - 1].cells =
      changed;

    const { keptDecisions } = await saveRescoredRun(run, user.id, result);

    return NextResponse.json({
      ok: true,
      keptDecisions,
      message: `Fixes applied. Score is now ${Number(result.run.readiness_score).toFixed(1)}%.`,
    });
  } catch (error) {
    if (error instanceof SourceNeedsInput) {
      return NextResponse.json({ error: error.message, needs: error.needs }, { status: 400 });
    }
    if (error instanceof AthenaConnectorError || error instanceof LiveLinkError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode || 400 });
    }
    if (error instanceof DqaValidationError || error instanceof SpreadsheetParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("POST /api/dqa-runs/[id]/cleanup failed:", error);
    return NextResponse.json(
      { error: "We couldn't apply the fixes. Try again in a moment." },
      { status: 500 }
    );
  }
}
