import { NextResponse } from "next/server";
import { getCurrentUser, unauthorizedResponse } from "../../../../lib/auth";
import { parseJsonBody } from "../../../../lib/api-guards";
import {
  AthenaConnectorError,
  fetchAthenaTableRows,
} from "../../../../lib/athena";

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

    const { headers, rows } = await fetchAthenaTableRows(
      {
        region: body.region,
        accessKeyId: body.accessKeyId,
        secretAccessKey: body.secretAccessKey,
        outputLocation: body.outputLocation,
      },
      body.database,
      body.table,
      25
    );

    return NextResponse.json({
      headers,
      rowCount: rows.length,
      sampleRows: rows.slice(0, 5),
    });
  } catch (error) {
    if (error instanceof AthenaConnectorError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Could not preview Athena table columns." },
      { status: 500 }
    );
  }
}
