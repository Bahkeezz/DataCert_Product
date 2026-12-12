import { getCurrentUser } from "../lib/auth";
import HomeDashboard from "../components/HomeDashboard";
import WelcomeLanding from "../components/WelcomeLanding";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    return <WelcomeLanding />;
  }
  return <HomeDashboard userName={user.name} />;
}
