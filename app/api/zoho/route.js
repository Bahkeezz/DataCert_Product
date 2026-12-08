import { NextResponse } from "next/server";
import { getCurrentUser, unauthorizedResponse } from "../../../lib/auth";
import { deleteZohoConnection, getZohoConnection, zohoConfig } from "../../../lib/zoho-oauth";

export const dynamic = "force-dynamic";

/** Is Zoho set up on this server, and has this person connected? */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorizedResponse();
  if (!zohoConfig()) return NextResponse.json({ configured: false, connected: false });
  try {
    const conn = await getZohoConnection(user.id);
    return NextResponse.json({
      configured: true,
      connected: Boolean(conn),
      email: conn?.email || null,
    });
  } catch {
    return NextResponse.json({ error: "Couldn't check your Zoho connection." }, { status: 500 });
  }
}

export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return unauthorizedResponse();
  try {
    await deleteZohoConnection(user.id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Couldn't disconnect Zoho. Try again." }, { status: 500 });
  }
}
