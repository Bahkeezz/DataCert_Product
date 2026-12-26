import { sql } from "./db";
import {
  classifyAgentClearance,
  computeOverallScore,
  gateFromScore,
} from "./dqa-engine";

// Shared by the Approve Payments API and the live-source Refresh API.
const DIMENSION_ORDER = [
  "completeness",
  "validity",
  "consistency",
  "integrity",
  "timeliness",
  "accuracy",
];

function sortDimensions(dimensions) {
  return [...dimensions].sort(
    (a, b) =>
      DIMENSION_ORDER.indexOf(a.dimension_name) -
      DIMENSION_ORDER.indexOf(b.dimension_name)
  );
}

export async function loadClearancePayload(requestedRunId, userId) {
  // Active payment-eligible runs for the Option A searchable dataset switcher.
  let recentRuns = await sql`
    SELECT
      id,
      project_name,
      check_purpose,
      source_type,
      source_platform,
      scoring_mode,
      unique_key_field,
      (column_mapping - 'field_points' - 'row_areas' - 'cleanup') AS column_mapping,
      total_rows,
      clean_rows,
      flagged_rows_count,
      readiness_score,
      gate_status,
      last_synced_at,
      created_at
    FROM dqa_runs
    WHERE user_id = ${userId}::uuid
      AND COALESCE((column_mapping->>'is_closed')::boolean, false) = false
      AND check_purpose = 'field_survey'
    ORDER BY created_at DESC
    LIMIT 200
  `;

  if (recentRuns.length === 0) {
    recentRuns = await sql`
      SELECT
        id,
        project_name,
        check_purpose,
        source_type,
        source_platform,
        scoring_mode,
        unique_key_field,
        (column_mapping - 'field_points' - 'row_areas' - 'cleanup') AS column_mapping,
        total_rows,
        clean_rows,
        flagged_rows_count,
        readiness_score,
        gate_status,
        last_synced_at,
        created_at
      FROM dqa_runs
      WHERE user_id = ${userId}::uuid
        AND COALESCE((column_mapping->>'is_closed')::boolean, false) = false
      ORDER BY created_at DESC
      LIMIT 200
    `;
  }

  let activeRows = [];
  if (requestedRunId) {
    activeRows = await sql`
      SELECT * FROM dqa_runs
      WHERE id = ${requestedRunId}::uuid AND user_id = ${userId}::uuid
      LIMIT 1
    `;
  }
  if (activeRows.length === 0 && recentRuns.length > 0) {
    activeRows = await sql`
      SELECT * FROM dqa_runs
      WHERE id = ${recentRuns[0].id}::uuid AND user_id = ${userId}::uuid
      LIMIT 1
    `;
  }

  if (activeRows.length === 0) {
    return {
      activeRun: null,
      dimensions: [],
      flaggedRows: [],
      recentRuns: [],
      approval: null,
      migrationPending: false,
    };
  }

  const activeRun = activeRows[0];
  if (!recentRuns.some((r) => r.id === activeRun.id)) {
    recentRuns = [
      {
        id: activeRun.id,
        project_name: activeRun.project_name,
        check_purpose: activeRun.check_purpose,
        source_type: activeRun.source_type,
        source_platform: activeRun.source_platform,
        scoring_mode: activeRun.scoring_mode,
        unique_key_field: activeRun.unique_key_field,
        column_mapping: activeRun.column_mapping,
        total_rows: activeRun.total_rows,
        clean_rows: activeRun.clean_rows,
        flagged_rows_count: activeRun.flagged_rows_count,
        readiness_score: activeRun.readiness_score,
        gate_status: activeRun.gate_status,
        last_synced_at: activeRun.last_synced_at,
        created_at: activeRun.created_at,
      },
      ...recentRuns,
    ];
  }

  const [dimensions, flaggedRows] = await Promise.all([
    sql`
      SELECT *
      FROM dimension_scores
      WHERE run_id = ${activeRun.id}::uuid
    `,
    sql`
      SELECT *
      FROM flagged_rows
      WHERE run_id = ${activeRun.id}::uuid
      ORDER BY agent_id ASC, row_number ASC, dimension_name ASC
    `,
  ]);

  let approval = null;
  let migrationPending = false;
  try {
    const approvalRows = await sql`
      SELECT *
      FROM clearance_approvals
      WHERE run_id = ${activeRun.id}::uuid
      ORDER BY created_at DESC
      LIMIT 1
    `;
    approval = approvalRows[0] || null;
  } catch (err) {
    const msg = String(err?.message || "").toLowerCase();
    if (err?.code === "42P01" || msg.includes("clearance_approvals")) {
      migrationPending = true;
    } else {
      throw err;
    }
  }

  return {
    activeRun,
    dimensions: sortDimensions(dimensions),
    flaggedRows,
    recentRuns,
    approval,
    migrationPending,
  };
}

export async function recalculateRunState(runId, userId) {
  const runs = await sql`
    SELECT *
    FROM dqa_runs
    WHERE id = ${runId}::uuid
      AND user_id = ${userId}::uuid
    LIMIT 1
  `;
  if (runs.length === 0) return null;
  const run = runs[0];

  const [dimensions, allFlags] = await Promise.all([
    sql`SELECT * FROM dimension_scores WHERE run_id = ${runId}::uuid`,
    sql`SELECT * FROM flagged_rows WHERE run_id = ${runId}::uuid`,
  ]);

  const openFlags = allFlags.filter((f) => f.resolution_status === "open");
  const openRowSet = new Set(openFlags.map((f) => f.row_number));
  const newFlaggedRowsCount = openRowSet.size;
  const newCleanRows = Math.max(0, Number(run.total_rows) - newFlaggedRowsCount);

  // The pass mark is saved with the check (95 standard, 98 strict)
  const runPassMark = Number(run.column_mapping?.pass_mark) === 98 ? 98 : 95;

  // Recalculate agent summaries without double counting
  const existingAgents = Array.isArray(run.agent_summaries)
    ? run.agent_summaries
    : [];
  const hasMappedAgents = existingAgents.length > 0;

  let updatedAgents = [];
  if (hasMappedAgents) {
    const agentMap = new Map();
    for (const a of existingAgents) {
      agentMap.set(a.agent_id, {
        ...a,
        open_row_nums: new Set(),
        issue_count: 0,
        resolved_count: 0,
        has_integrity_flag: false,
      });
    }
    for (const f of allFlags) {
      if (!agentMap.has(f.agent_id)) {
        agentMap.set(f.agent_id, {
          agent_id: f.agent_id,
          agent_name: f.agent_name,
          total_rows: 1,
          open_row_nums: new Set(),
          issue_count: 0,
          resolved_count: 0,
          has_integrity_flag: false,
        });
      }
      const rec = agentMap.get(f.agent_id);
      if (f.resolution_status === "open") {
        rec.open_row_nums.add(f.row_number);
        rec.issue_count += 1;
        if (f.dimension_name === "integrity") {
          rec.has_integrity_flag = true;
        }
      } else {
        rec.resolved_count += 1;
      }
    }

    updatedAgents = Array.from(agentMap.values())
      .map((a) => {
        const flaggedCount = a.open_row_nums.size;
        const cleanCount = Math.max(0, Number(a.total_rows) - flaggedCount);
        const scorePct =
          Number(a.total_rows) > 0
            ? Number(((cleanCount / Number(a.total_rows)) * 100).toFixed(2))
            : 100;
        const category = classifyAgentClearance({
          scorePct,
          openFlags: flaggedCount,
          resolvedFlags: a.resolved_count,
          hasIntegrityFlag: a.has_integrity_flag,
          thresholdPct: runPassMark,
        });
        return {
          agent_id: a.agent_id,
          agent_name: a.agent_name || null,
          agent_contact: a.agent_contact || null,
          field_behaviour: a.field_behaviour || null,
          home_area: a.home_area ?? null,
          total_rows: Number(a.total_rows),
          clean_rows: cleanCount,
          flagged_rows: flaggedCount,
          issue_count: a.issue_count,
          resolved_count: a.resolved_count,
          has_integrity_flag: a.has_integrity_flag,
          score_pct: scorePct,
          clearance_category: category,
          payout_status: category.startsWith("cleared") ? "cleared" : "paused",
        };
      })
      .sort((a, b) => a.score_pct - b.score_pct);
  }

  // Update each applicable dimension_score based on remaining open flags per dimension
  const updatedDims = [];
  for (const d of dimensions) {
    if (!d.is_applicable) {
      updatedDims.push(d);
      continue;
    }
    const openDimFlags = openFlags.filter(
      (f) => f.dimension_name === d.dimension_name
    );
    const openDimRows = new Set(openDimFlags.map((f) => f.row_number)).size;

    let newPassed = Number(d.total_count);
    if (d.dimension_name === "completeness") {
      // Keep proportional improvement when open completeness flags are resolved
      newPassed = openDimRows === 0 ? Number(d.total_count) : Number(d.passed_count);
    } else {
      newPassed = Math.max(0, Number(d.total_count) - openDimRows);
    }

    const newPct =
      Number(d.total_count) > 0
        ? Number(((newPassed / Number(d.total_count)) * 100).toFixed(2))
        : 100;

    await sql`
      UPDATE dimension_scores
      SET passed_count = ${newPassed}, score_pct = ${newPct}
      WHERE id = ${d.id}::uuid
    `;
    updatedDims.push({ ...d, passed_count: newPassed, score_pct: newPct });
  }

  const newReadiness = computeOverallScore(
    updatedDims,
    run.scoring_mode || "equal"
  );
  const newGate = gateFromScore(newReadiness, runPassMark);

  await sql`
    UPDATE dqa_runs
    SET
      clean_rows = ${newCleanRows},
      flagged_rows_count = ${newFlaggedRowsCount},
      readiness_score = ${newReadiness},
      gate_status = ${newGate},
      agent_summaries = ${JSON.stringify(updatedAgents)}::jsonb
    WHERE id = ${runId}::uuid
      AND user_id = ${userId}::uuid
  `;

  return loadClearancePayload(runId, userId);
}
