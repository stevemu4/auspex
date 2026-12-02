import { getCurrentUser } from "../app-auth";
import { isAdminEmail } from "../admin-auth";
import { SiteHeader } from "../archive-ui/site-chrome";
import { previewEnabled } from "../../lib/archive/store";
import CreativeStudio from "./CreativeStudio";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI 创作室 · AUSPEX" };
export default async function StudioPage() {
  const preview = previewEnabled();
  const user = preview ? { id: "preview", displayName: "预览", email: "" } : await getCurrentUser();

  return (
    <>
      <SiteHeader
        viewer={
          user
            ? {
                displayName: user.displayName,
                email: user.email,
                isAdmin: preview || (await isAdminEmail(user.email)),
              }
            : undefined
        }
        preview={preview}
      />
      <CreativeStudio key={user?.id ?? "guest"} owner={user?.id ?? "guest"} />
    </>
  );
}
