import { getCurrentUser } from "../lib/auth";
import UploadWorkspace from "../components/UploadWorkspace";
import WelcomeLanding from "../components/WelcomeLanding";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    return <WelcomeLanding />;
  }
  return <UploadWorkspace />;
}
