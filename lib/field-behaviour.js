// Shared by the scoring engine (server) and the Upload screen (browser).

export const SECONDS_PER_QUESTION = 6;
export const MIN_INTERVIEW_FLOOR_SECONDS = 120;
export const AUTO_MIN_INTERVIEW_MAX_SECONDS = 600; // cap automatic default at 10 min for wide tables

function normalize(header) {
  return String(header || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_/]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

// Kobo/ODK system columns that are not questions the agent asks
export function isMetadataHeader(raw) {
  const text = String(raw || "").trim();
  if (!text || text.startsWith("_")) return true;
  if (/(^|\/)(meta|formhub)\//i.test(text)) return true;
  const base = normalize(text.split("/").pop());
  return /^(start|end|today|deviceid|subscriberid|simserial|phonenumber|username|audit|instanceid|instance_id|uuid|version|starttime|endtime|start_time|end_time|duration_seconds|duration_sec|interview_seconds)$/.test(
    base
  );
}

export function countQuestions(headers) {
  return (headers || []).filter((h) => !isMetadataHeader(h)).length;
}

export function autoMinInterviewSeconds(headers) {
  return Math.min(
    AUTO_MIN_INTERVIEW_MAX_SECONDS,
    Math.max(
      MIN_INTERVIEW_FLOOR_SECONDS,
      countQuestions(headers) * SECONDS_PER_QUESTION
    )
  );
}
