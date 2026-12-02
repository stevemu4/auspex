import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "../../app-auth";
import { archiveContext } from "../../../lib/archive/access";
import { previewEnabled } from "../../../lib/archive/store";
import { SiteHeader } from "../../archive-ui/site-chrome";
import CollectionView from "./view";
export const dynamic = "force-dynamic";
export default async function CollectionPage() {
  if (!previewEnabled() && !(await getCurrentUser())) redirect("/login");
  const c = await archiveContext();
  if (!c.admin) notFound();
  return (
    <>
      <SiteHeader viewer={{ ...c.user, isAdmin: true }} preview={previewEnabled()} />
      <CollectionView />
    </>
  );
}
