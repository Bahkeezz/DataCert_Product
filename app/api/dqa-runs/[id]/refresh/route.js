import { NextResponse } from "next/server";
import { sql } from "../../../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../../../lib/auth";
import { isValidUuid, parseJsonBody } from "../../../../../lib/api-guards";
import { DqaValidationError } from "../../../../../lib/dqa-engine";
import { SpreadsheetParseError } from "../../../../../lib/spreadsheet";
import { AthenaConnectorError } from "../../../../../lib/athena";
import { LiveLinkError } from "../../../../../lib/live-links";
import {
  evaluateRunRows,
  isLiveSource,
  loadRunRows,
  saveRescoredRun,
  SourceNeedsInput,
} from "../../../../../lib/run-rescore";

export const dynamic = "force-dynamic";

/**
 * POST /api/dqa-runs/:id/refresh
 * Pulls the latest data from the check's live source and re-scores the same check.
 * Secrets (Kobo token, Athena keys, Zoho token) are sent with the request and never stored.
 */
export async function POST(request, context) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return unauthorizedResponse();
    }
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid check ID." }, { status: 400 });
    }

    const { body, errorResponse } = await parseJsonBody(request);
    if (errorResponse) {
      return errorResponse;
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

    if (!isLiveSource(run)) {
      return NextResponse.json(
        {
          error:
            "This check came from an uploaded file, so there's nothing to refresh. Upload the new file instead.",
        },
        { status: 400 }
      );
    }

    const source = await loadRunRows(run, { secrets: body, userId: user.id });
    const minMinutes = Number(body?.minInterviewMinutes);
    const overrides =
      Number.isFinite(minMinutes) && minMinutes > 0
        ? { minInterviewSeconds: Math.round(minMinutes * 60) }
        : {};
    const result = evaluateRunRows(run, source, overrides);
    const { keptDecisions } = await saveRescoredRun(run, user.id, result, { touchSync: true });

    return NextResponse.json({
      ok: true,
      keptDecisions,
      message: `Refreshed. ${result.run.total_rows} rows checked.`,
    });
  } catch (error) {
    if (error instanceof SourceNeedsInput) {
      return NextResponse.json({ error: error.message, needs: error.needs }, { status: 400 });
    }
    if (error instanceof AthenaConnectorError || error instanceof LiveLinkError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode || 400 }
      );
    }
    if (error instanceof DqaValidationError || error instanceof SpreadsheetParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("POST /api/dqa-runs/[id]/refresh failed:", error);
    return NextResponse.json(
      { error: "We couldn't refresh this check. Try again in a moment." },
      { status: 500 }
    );
  }
}
