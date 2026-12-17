import { Resend } from "resend";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Send the Stage 2 Operations Approval email via Resend.
 * Fails gracefully when RESEND_API_KEY is missing or delivery errors occur.
 */
export async function sendOperationsApprovalEmail({
  to,
  projectName,
  meName,
  clearedCount,
  heldCount,
  approvalUrl,
  note = "",
}) {
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  if (!apiKey) {
    return { sent: false, reason: "Email not configured" };
  }

  const recipient = String(to || "").trim();
  if (!recipient) {
    return { sent: false, reason: "No recipient email provided" };
  }

  const fromAddress =
    String(process.env.RESEND_FROM_EMAIL || "").trim() ||
    "onboarding@resend.dev";

  const safeProject = escapeHtml(projectName || "Field Survey Run");
  const safeApproverName = escapeHtml(meName || "Approver");
  const safeUrl = escapeHtml(approvalUrl || "");
  const safeNote = escapeHtml(String(note || "").trim());
  const safeCleared = Number(clearedCount) || 0;
  const safeHeld = Number(heldCount) || 0;

  const subject = `DataCert Payment Clearance Report: ${projectName || "Field Survey Run"}`;

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeProject}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F8FAFC;font-family:'Poppins','Segoe UI',Arial,sans-serif;color:#0F172A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;background-color:#F8FAFC;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;">
            <tr>
              <td style="background-color:#206542;padding:22px 28px;color:#FFFFFF;">
                <div style="font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#B3C03E;margin-bottom:4px;">
                  DataCert
                </div>
                <div style="font-size:20px;font-weight:700;line-height:1.3;">
                  Payment Clearance Summary
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">
                  Hello,
                </p>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155;">
                  <strong>${safeApproverName}</strong> completed the data quality review for
                  <strong>${safeProject}</strong> and shared the payment clearance summary below.
                </p>
                ${
                  safeNote
                    ? `<p style="margin:0 0 20px;padding:12px 14px;background-color:#F8FAFC;border-left:3px solid #206542;font-size:13px;line-height:1.5;color:#334155;">${safeNote}</p>`
                    : ""
                }
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 24px;border:1px solid #E2E8F0;border-radius:8px;background-color:#F8FAFC;">
                  <tr>
                    <td style="padding:14px 18px;border-right:1px solid #E2E8F0;width:50%;">
                      <div style="font-size:11px;font-weight:600;text-transform:uppercase;color:#64748B;">
                        Approved for Payment
                      </div>
                      <div style="font-size:22px;font-weight:700;color:#206542;margin-top:2px;">
                        ${safeCleared} agent(s)
                      </div>
                    </td>
                    <td style="padding:14px 18px;width:50%;">
                      <div style="font-size:11px;font-weight:600;text-transform:uppercase;color:#64748B;">
                        On Hold / Return to Field
                      </div>
                      <div style="font-size:22px;font-weight:700;color:#475569;margin-top:2px;">
                        ${safeHeld} agent(s)
                      </div>
                    </td>
                  </tr>
                </table>
                <div style="margin:0 0 22px;">
                  <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;background-color:#206542;color:#FFFFFF;font-size:14px;font-weight:600;text-decoration:none;border-radius:6px;">
                    Open Payment Clearance Report
                  </a>
                </div>
                <p style="margin:0 0 6px;font-size:12px;color:#64748B;">
                  If the button does not open, copy and paste this link into your browser:
                </p>
                <p style="margin:0;font-size:12px;word-break:break-all;color:#206542;">
                  <a href="${safeUrl}" style="color:#206542;text-decoration:underline;">${safeUrl}</a>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;">
                Sent via DataCert Payment Clearance.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `DataCert Payment Clearance Summary`,
    ``,
    `${meName || "Approver"} completed the data quality review for ${projectName || "Field Survey Run"}.`,
    safeNote ? `Note: ${String(note || "").trim()}` : "",
    `Approved for payment: ${safeCleared} agent(s)`,
    `On hold / Return to field: ${safeHeld} agent(s)`,
    ``,
    `Open report: ${approvalUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from: fromAddress,
      to: recipient,
      subject,
      html,
      text,
    });

    if (error) {
      return {
        sent: false,
        reason: error.message || "Email provider rejected the request",
      };
    }

    return { sent: true, id: data?.id || null };
  } catch (err) {
    return {
      sent: false,
      reason: err?.message || "Unexpected error sending email",
    };
  }
}

/**
 * Send a "reset your password" email. Returns { sent, reason }.
 */
export async function sendPasswordResetEmail({ to, name, resetUrl }) {
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  if (!apiKey) {
    return { sent: false, reason: "Email not configured" };
  }
  const fromAddress =
    String(process.env.RESEND_FROM_EMAIL || "").trim() || "onboarding@resend.dev";

  const safeName = escapeHtml(String(name || "").split(/\s+/)[0] || "there");
  const safeUrl = escapeHtml(resetUrl);
  const subject = "Reset your DataCert password";

  const html = `<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:0;background-color:#F8FAFC;font-family:'Poppins','Segoe UI',Arial,sans-serif;color:#0F172A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;background-color:#F8FAFC;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background-color:#206542;padding:20px 28px;color:#FFFFFF;font-size:18px;font-weight:700;">
                DataCert
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hi ${safeName},</p>
                <p style="margin:0 0 22px;font-size:15px;line-height:1.6;">
                  Click the button to choose a new password. The link works for 1 hour.
                </p>
                <a href="${safeUrl}" style="display:inline-block;background-color:#206542;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px;">
                  Reset password
                </a>
                <p style="margin:22px 0 0;font-size:13px;line-height:1.6;color:#475569;">
                  If you didn't ask for this, ignore this email. Your password stays the same.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `Hi ${String(name || "").split(/\s+/)[0] || "there"},`,
    ``,
    `Choose a new DataCert password here (works for 1 hour):`,
    resetUrl,
    ``,
    `If you didn't ask for this, ignore this email.`,
  ].join("\n");

  try {
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({ from: fromAddress, to, subject, html, text });
    if (error) return { sent: false, reason: error.message || "Email provider rejected the request" };
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err?.message || "Unexpected error sending email" };
  }
}
