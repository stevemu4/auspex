import { redirect } from "next/navigation";
import { getCurrentUser } from "../app-auth";
import { AccountAuth } from "../archive-ui/account-auth";
import { previewEnabled } from "../../lib/archive/store";
export const dynamic = "force-dynamic";
export const metadata = { title: "AUSPEX · 登录" };
export default async function LoginPage() {
  const preview = previewEnabled();
  if (!preview && (await getCurrentUser())) redirect("/");
  return <AccountAuth preview={preview} />;
}
