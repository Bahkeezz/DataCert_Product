import { NextResponse } from "next/server";
import { getCurrentUser, unauthorizedResponse } from "../../../../lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return unauthorizedResponse("Not signed in.");
  }
  return NextResponse.json({ user });
}
