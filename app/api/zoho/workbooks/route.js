import { NextResponse } from "next/server";
import { getCurrentUser, unauthorizedResponse } from "../../../../lib/auth";
import { LiveLinkError } from "../../../../lib/live-links";
import { listZohoWorkbooks } from "../../../../lib/zoho-oauth";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorizedResponse();
  try {
    const workbooks = await listZohoWorkbooks(user.id);
    if (!workbooks) return NextResponse.json({ error: "Connect Zoho first." }, { status: 400 });
    return NextResponse.json({ workbooks });
  } catch (err) {
    const status = err instanceof LiveLinkError ? err.statusCode : 500;
    return NextResponse.json({ error: err instanceof LiveLinkError ? err.message : "We couldn't list your Zoho sheets." }, { status });
  }
}
