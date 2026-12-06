import { NextResponse } from "next/server";
import {
  fetchKoboSubmissions,
  SpreadsheetParseError,
} from "../../../lib/spreadsheet";
import { getCurrentUser, unauthorizedResponse } from "../../../lib/auth";
import { parseJsonBody } from "../../../lib/api-guards";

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
    const { rawHeaders, dataRows } = await fetchKoboSubmissions({
      serverUrl: body.serverUrl,
      assetUid: body.assetUid,
      apiToken: body.apiToken,
    });

    return NextResponse.json({
      headers: rawHeaders,
      rowCount: dataRows.length,
    });
  } catch (error) {
    if (error instanceof SpreadsheetParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Could not preview KoboToolbox submissions." },
      { status: 500 }
    );
  }
}
