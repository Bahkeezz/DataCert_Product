/**
 * One rule for an agent's payment status, used by Approve Payments and Insights.
 *   ready  = no open issues and score at or above the pass mark
 *   back   = duplicate/blank IDs, or score under 80%
 *   review = everything else
 */
export function agentStatus({ scorePct, openCount, hasIntegrity, passMark = 95 }) {
  if (openCount === 0 && Number(scorePct) >= passMark) return "ready";
  if (hasIntegrity || Number(scorePct) < 80) return "back";
  return "review";
}

export const STATUS_LABELS = {
  ready: "Ready to pay",
  review: "Needs review",
  back: "Send back to field",
};
