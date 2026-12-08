import { NextResponse } from "next/server";
import { getCurrentUser, unauthorizedResponse } from "../../../lib/auth";
import { parseJsonBody } from "../../../lib/api-guards";
import { fetchLiveLinkDataset, LiveLinkError } from "../../../lib/live-links";
import { getZohoAccessToken } from "../../../lib/zoho-oauth";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return unauthorizedResponse();
    }

    const { body, errorResponse } = await parseJsonBody(request);
    if (errorResponse) {
      return errorResponse;
    }

    const result = await fetchLiveLinkDataset({
      platform: String(body.platform || "google_sheets").trim(),
      url: body.url,
      apiToken: body.apiToken,
      sheetName: String(body.sheetName || "").trim(),
      getZohoToken: () => getZohoAccessToken(user.id),
    });

    return NextResponse.json({
      sheets: result.sheets,
      activeSheet: result.activeSheet,
      headers: result.headers,
      rowCount: result.rowCount,
    });
  } catch (error) {
    if (error instanceof LiveLinkError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode || 400 }
      );
    }
    return NextResponse.json(
      { error: "Could not read columns from the provided live link." },
      { status: 500 }
    );
  }
}
