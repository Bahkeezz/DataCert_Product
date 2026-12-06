import { NextResponse } from "next/server";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value) {
  return UUID_REGEX.test(String(value || "").trim());
}

/**
 * Validate uploaded File/Blob presence, non-empty content, and 10 MB limit.
 * Returns a NextResponse(400/413) on failure, or null when valid.
 */
export function validateUploadedFile(file, label = "File", options = {}) {
  const { required = true, emptyMessage, maxBytes = MAX_UPLOAD_BYTES } = options;

  if (
    !file ||
    typeof file === "string" ||
    typeof file.arrayBuffer !== "function"
  ) {
    if (!required) return null;
    return NextResponse.json(
      { error: emptyMessage || `No ${label.toLowerCase()} uploaded.` },
      { status: 400 }
    );
  }

  if (file.size === 0) {
    if (!required) return null;
    return NextResponse.json(
      { error: `File "${file.name || label}" is empty (0 bytes).` },
      { status: 400 }
    );
  }

  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return NextResponse.json(
      {
        error: `File "${file.name || label}" exceeds the ${maxMb} MB upload limit. Upload a smaller file.`,
      },
      { status: 413 }
    );
  }

  return null;
}

/**
 * Parse a JSON request body safely without throwing raw SyntaxError details.
 * Returns { body, errorResponse }.
 */
export async function parseJsonBody(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return {
        body: null,
        errorResponse: NextResponse.json(
          { error: "Invalid request payload. Expected a JSON object." },
          { status: 400 }
        ),
      };
    }
    return { body, errorResponse: null };
  } catch {
    return {
      body: null,
      errorResponse: NextResponse.json(
        { error: "Malformed JSON request body." },
        { status: 400 }
      ),
    };
  }
}
