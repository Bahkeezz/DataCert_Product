export const DIMENSION_LABELS = {
  completeness: "Completeness",
  validity: "Validity",
  consistency: "Consistency",
  integrity: "Integrity",
  timeliness: "Timeliness",
  accuracy: "Accuracy",
};

// One plain-language line per dimension, shown under the score cards.
export const DIMENSION_HELP = {
  completeness: "Are required answers filled in?",
  validity: "Are phone numbers, dates and GPS in the right format?",
  consistency: "Do related answers agree with each other?",
  integrity: "Are there duplicate or copied responses?",
  timeliness: "Was the data collected in the expected period?",
  accuracy: "Are the values realistic?",
};

export const DIMENSION_ORDER = [
  "completeness",
  "validity",
  "consistency",
  "integrity",
  "timeliness",
  "accuracy",
];

export function formatDateTime(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function downloadCsv(filename, headers, rows) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    headers.map(esc).join(","),
    ...rows.map((r) => r.map(esc).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function groupFlagsByDimension(flags) {
  const map = new Map();
  for (const dim of DIMENSION_ORDER) {
    map.set(dim, []);
  }
  for (const item of flags || []) {
    const key = String(item.dimension_name || "other").toLowerCase();
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return Array.from(map.entries())
    .filter(([, list]) => list.length > 0)
    .map(([dimension, list]) => ({
      dimension,
      label: DIMENSION_LABELS[dimension] || dimension,
      rows: list,
    }));
}

export function buildAgentErrorMessage({
  agentId,
  agentName,
  projectName,
  openFlags,
}) {
  const displayAgent = agentName ? `${agentName} (${agentId})` : agentId;
  const groups = groupFlagsByDimension(openFlags);
  const sections = groups.map((g) => {
    const lines = g.rows.map(
      (r) =>
        `  - Row #${r.row_number} (${r.unique_key_value}): ${r.error_message}`
    );
    return `${g.label} (${g.rows.length}):\n${lines.join("\n")}`;
  });
  return [
    `DataCert Field Correction Notice: ${displayAgent}`,
    `Survey: ${projectName}`,
    `Open rows to fix (${openFlags.length} issue items):`,
    "",
    ...sections,
    "",
    "Please verify and resubmit clean records for these rows.",
  ].join("\n");
}
