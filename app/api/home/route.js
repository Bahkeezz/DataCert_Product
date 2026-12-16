import { NextResponse } from "next/server";
import { sql } from "../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../lib/auth";

export const dynamic = "force-dynamic";

// Checks that read from a source DataCert can refresh (same list as RefreshButton).
const LIVE_PLATFORMS = [
  "kobotoolbox_api",
  "google_sheets",
  "google_forms",
  "zoho_sheet",
  "zoho_forms",
  "athena",
];

// The latest check for each live source that has not been closed (a source checked twice counts once).
function liveRunsQuery(userId) {
  return sql`
    SELECT * FROM (
      SELECT DISTINCT ON (source_config::text)
        id, project_name, source_config, unique_key_field, last_synced_at, created_at,
        readiness_score, gate_status, total_rows, column_mapping
      FROM dqa_runs
      WHERE user_id = ${userId}::uuid
        AND source_config->>'platform' = ANY(${LIVE_PLATFORMS})
      ORDER BY source_config::text, created_at DESC
    ) latest
    WHERE COALESCE((latest.column_mapping->>'is_closed')::boolean, false) = false
    ORDER BY COALESCE(last_synced_at, created_at) DESC
  `;
}

async function safe(promise, fallback) {
  try {
    return await promise;
  } catch {
    return fallback;
  }
}

// Numbers for the menu badges: forms still to fix, live data sources, agents ready to pay.
async function loadCounts(userId) {
  const [pendingForms, liveSources, latestField] = await Promise.all([
    safe(
      sql`
        SELECT COUNT(*)::int AS n FROM (
          SELECT DISTINCT ON (lower(form_name))
            status,
            COALESCE((checks_detail->>'is_closed')::boolean, false) AS is_closed
          FROM form_checks
          WHERE user_id = ${userId}::uuid
          ORDER BY lower(form_name), created_at DESC
        ) latest
        WHERE status = 'blocked'
          AND is_closed = false
      `,
      [{ n: 0 }]
    ),
    safe(liveRunsQuery(userId), []),
    safe(
      sql`
        SELECT
          id,
          (SELECT COUNT(*) FROM jsonb_array_elements(agent_summaries) a
             WHERE a->>'payout_status' = 'cleared')::int AS ready,
          jsonb_array_length(agent_summaries)::int AS agents
        FROM dqa_runs
        WHERE user_id = ${userId}::uuid
          AND check_purpose = 'field_survey'
          AND jsonb_array_length(agent_summaries) > 0
          AND COALESCE((column_mapping->>'is_closed')::boolean, false) = false
        ORDER BY created_at DESC
        LIMIT 1
      `,
      []
    ),
  ]);
  const field = latestField[0];
  return {
    pendingForms: pendingForms[0]?.n || 0,
    liveSources: liveSources.length,
    readyAgents: field?.ready || 0,
    sentBackAgents: field ? Math.max(0, field.agents - field.ready) : 0,
    paymentRunId: field?.id || null,
  };
}

export async function GET(request) {
  const user = await getCurrentUser();
  if (!user) return unauthorizedResponse();

  try {
    const params = new URL(request.url).searchParams;
    if (params.get("live") === "1") {
      const live = await safe(liveRunsQuery(user.id), []);
      return NextResponse.json({
        live: live.map((r) => ({
          id: r.id,
          project_name: r.project_name,
          // Only what the page needs; never keys or tokens.
          source_config: {
            platform: r.source_config?.platform,
            sheetName: r.source_config?.sheetName || null,
            database: r.source_config?.database || null,
            table: r.source_config?.table || null,
          },
          unique_key_field: r.unique_key_field || null,
          last_synced_at: r.last_synced_at,
          created_at: r.created_at,
          readiness_score: Number(r.readiness_score),
          gate_status: r.gate_status,
          total_rows: r.total_rows,
        })),
      });
    }

    const counts = await loadCounts(user.id);
    if (params.get("counts") === "1") {
      return NextResponse.json({ counts });
    }

    const [runs, month, weeks, forms, formTotals, approvals] = await Promise.all([
      safe(
        sql`
          SELECT * FROM (
            SELECT
              id, project_name, check_purpose, source_type, total_rows, clean_rows,
              flagged_rows_count, readiness_score, gate_status, created_at,
              ROW_NUMBER() OVER (ORDER BY created_at) AS batch_no
            FROM dqa_runs
            WHERE user_id = ${user.id}::uuid
          ) numbered
          ORDER BY created_at DESC
          LIMIT 10
        `,
        []
      ),
      safe(
        sql`
          SELECT
            COALESCE(SUM(total_rows), 0)::int AS rows,
            COALESCE(SUM(clean_rows), 0)::int AS clean
          FROM dqa_runs
          WHERE user_id = ${user.id}::uuid
            AND created_at >= date_trunc('month', NOW())
        `,
        [{ rows: 0, clean: 0 }]
      ),
      safe(
        sql`
          SELECT
            AVG(readiness_score) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days') AS this_week,
            AVG(readiness_score) FILTER (
              WHERE created_at < NOW() - INTERVAL '7 days'
                AND created_at >= NOW() - INTERVAL '14 days'
            ) AS last_week
          FROM dqa_runs
          WHERE user_id = ${user.id}::uuid
        `,
        [{}]
      ),
      safe(
        sql`
          SELECT id, form_name, status, checks_detail, blockers, created_at
          FROM form_checks
          WHERE user_id = ${user.id}::uuid
          ORDER BY created_at DESC
          LIMIT 10
        `,
        []
      ),
      safe(
        sql`
          SELECT COUNT(*)::int AS n, MAX(created_at) AS last_at
          FROM form_checks
          WHERE user_id = ${user.id}::uuid
        `,
        [{ n: 0, last_at: null }]
      ),
      safe(
        sql`
          SELECT
            ca.id, ca.run_id, ca.me_status, ca.ops_status, ca.created_at,
            jsonb_array_length(ca.cleared_agents_snapshot)::int AS cleared,
            jsonb_array_length(ca.held_agents_snapshot)::int AS held,
            r.project_name
          FROM clearance_approvals ca
          JOIN dqa_runs r ON r.id = ca.run_id
          WHERE r.user_id = ${user.id}::uuid
          ORDER BY ca.created_at DESC
          LIMIT 10
        `,
        []
      ),
    ]);

    const latest = runs[0] || null;
    const dimensions = latest
      ? await safe(
          sql`
            SELECT dimension_name, is_applicable, score_pct
            FROM dimension_scores
            WHERE run_id = ${latest.id}::uuid
          `,
          []
        )
      : [];

    const thisWeek = weeks[0]?.this_week == null ? null : Number(weeks[0].this_week);
    const lastWeek = weeks[0]?.last_week == null ? null : Number(weeks[0].last_week);

    return NextResponse.json({
      counts,
      latest: latest
        ? {
            id: latest.id,
            score: Number(latest.readiness_score),
            gate: latest.gate_status,
            rows: latest.total_rows,
            dimensions: dimensions.map((d) => ({
              name: d.dimension_name,
              score: d.is_applicable && d.score_pct != null ? Number(d.score_pct) : null,
            })),
          }
        : null,
      weekChange: thisWeek != null && lastWeek != null ? Number((thisWeek - lastWeek).toFixed(1)) : null,
      month: {
        rows: month[0]?.rows || 0,
        cleanPct: month[0]?.rows ? Number(((month[0].clean / month[0].rows) * 100).toFixed(1)) : null,
      },
      formsChecked: formTotals[0]?.n || 0,
      lastFormAt: formTotals[0]?.last_at || null,
      runs: runs.map((r) => ({
        id: r.id,
        batch: Number(r.batch_no),
        name: r.project_name,
        rows: r.total_rows,
        flagged: r.flagged_rows_count,
        score: Number(r.readiness_score),
        gate: r.gate_status,
        at: r.created_at,
      })),
      forms: forms.map((f) => ({
        id: f.id,
        name: f.form_name,
        status: f.status,
        questions: Number(f.checks_detail?.total_questions) || null,
        issues: Array.isArray(f.blockers) ? f.blockers.length : 0,
        at: f.created_at,
      })),
      payments: approvals.map((a) => ({
        id: a.id,
        runId: a.run_id,
        name: a.project_name,
        cleared: a.cleared,
        held: a.held,
        approved: a.me_status === "approved",
        at: a.created_at,
      })),
    });
  } catch (error) {
    console.error("GET /api/home failed:", error);
    return NextResponse.json({ error: "Couldn't load your overview." }, { status: 500 });
  }
}
