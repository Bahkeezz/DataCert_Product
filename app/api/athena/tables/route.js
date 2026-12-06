import { NextResponse } from "next/server";
import { getCurrentUser, unauthorizedResponse } from "../../../../lib/auth";
import { parseJsonBody } from "../../../../lib/api-guards";
import {
  AthenaConnectorError,
  listAthenaTables,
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

    const tables = await listAthenaTables(
      {
        region: body.region,
        accessKeyId: body.accessKeyId,
        secretAccessKey: body.secretAccessKey,
      },
      body.database
    );

    return NextResponse.json({ tables });
  } catch (error) {
    if (error instanceof AthenaConnectorError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Could not load Athena tables." },
      { status: 500 }
    );
  }
}
