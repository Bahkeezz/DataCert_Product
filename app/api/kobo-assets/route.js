import { NextResponse } from "next/server";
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

    const serverUrl = String(body.serverUrl || "https://kf.kobotoolbox.org")
      .trim()
      .replace(/\/+$/, "");
    const apiToken = String(body.apiToken || "").trim();

    if (!apiToken) {
      return NextResponse.json(
        { error: "Enter your KoboToolbox API Token before loading forms." },
        { status: 400 }
      );
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(serverUrl);
    } catch {
      return NextResponse.json(
        { error: "Enter a valid KoboToolbox Server URL (e.g. https://kf.kobotoolbox.org)." },
        { status: 400 }
      );
    }
    if (!["https:", "http:"].includes(parsedUrl.protocol)) {
      return NextResponse.json(
        { error: "Kobo Server URL must use https:// or http://." },
        { status: 400 }
      );
    }

    const endpoint = `${parsedUrl.origin}/api/v2/assets/?asset_type=survey`;
    let resp;
    try {
      resp = await fetch(endpoint, {
        headers: {
          Authorization: `Token ${apiToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      return NextResponse.json(
        {
          error: `Could not reach KoboToolbox server at ${parsedUrl.origin}. Verify the URL and connection.`,
        },
        { status: 502 }
      );
    }

    if (resp.status === 401 || resp.status === 403) {
      return NextResponse.json(
        {
          error:
            "KoboToolbox rejected this API Token. Verify your token in Account Settings.",
        },
        { status: 401 }
      );
    }

    if (!resp.ok) {
      return NextResponse.json(
        { error: `KoboToolbox returned HTTP ${resp.status} while listing forms.` },
        { status: 502 }
      );
    }

    const data = await resp.json().catch(() => null);
    const rawResults = Array.isArray(data?.results)
      ? data.results
      : Array.isArray(data)
        ? data
        : [];

    const assets = rawResults
      .filter((item) => item && item.uid)
      .map((item) => ({
        uid: String(item.uid),
        name: String(item.name || item.uid).trim(),
        submissionCount: Number(item.deployment__submission_count ?? 0) || 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({ assets });
  } catch {
    return NextResponse.json(
      { error: "Could not load KoboToolbox forms." },
      { status: 500 }
    );
  }
}
