import { AccountAuth } from "../../archive-ui/account-auth";
import { notFound } from "next/navigation";
import { getCurrentUser } from "../../app-auth";
import { ownsPrivateRooms } from "../../../lib/archive/private-rooms";
import { archiveContext } from "../../../lib/archive/access";
import { previewEnabled } from "../../../lib/archive/store";
import { SiteHeader } from "../../archive-ui/site-chrome";
import CollectionView from "./view";
export const dynamic = "force-dynamic";
export default async function CollectionPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const startReview = (await searchParams).view === "conflict";
  if (!previewEnabled() && !(await getCurrentUser())) return <AccountAuth />;
  const c = await archiveContext();
  if (!c.admin) notFound();
  return (
    <>
      <SiteHeader
        viewer={{ ...c.user, isAdmin: true, privateRooms: ownsPrivateRooms(c.user) }}
        preview={previewEnabled()}
      />
      <CollectionView preview={previewEnabled()} startReview={startReview} />
    </>
  );
}
