import UploadWorkspace from "../../components/UploadWorkspace";

export const dynamic = "force-dynamic";

export const metadata = { title: "Check data · DataCert" };

export default async function CheckDataPage({ searchParams }) {
  const resolved = await searchParams;
  const initialRunId = typeof resolved?.runId === "string" ? resolved.runId : "";
  return <UploadWorkspace initialRunId={initialRunId} />;
}
