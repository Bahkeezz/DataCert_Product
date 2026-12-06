import { NextResponse } from "next/server";
import {
  inspectWorkbookBuffer,
  SpreadsheetParseError,
} from "../../../lib/spreadsheet";
import { getCurrentUser, unauthorizedResponse } from "../../../lib/auth";
import { validateUploadedFile } from "../../../lib/api-guards";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return unauthorizedResponse();
    }
    const formData = await request.formData();
    const file = formData.get("file");
    const sheetName = String(formData.get("sheetName") || "").trim();

    const fileError = validateUploadedFile(file, "Workbook file", {
      emptyMessage: "Upload a .csv or .xlsx file to inspect headers.",
    });
    if (fileError) {
      return fileError;
    }

    const buf = await file.arrayBuffer();
    const preview = await inspectWorkbookBuffer(buf, file.name, sheetName);
    return NextResponse.json(preview);
  } catch (error) {
    if (error instanceof SpreadsheetParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("POST /api/workbook-preview failed:", error);
    return NextResponse.json(
      { error: "Could not inspect workbook sheets or headers." },
      { status: 500 }
    );
  }
}
