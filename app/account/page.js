import { redirect } from "next/navigation";
import { getCurrentUser } from "../../lib/auth";
import AccountView from "../../components/AccountView";

export const dynamic = "force-dynamic";

export const metadata = { title: "Account · DataCert" };

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account");
  return <AccountView user={{ name: user.name, email: user.email }} />;
}
