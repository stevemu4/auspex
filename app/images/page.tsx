import { notFound, redirect } from "next/navigation";
import { archiveContext } from "../../lib/archive/access";
import { previewEnabled } from "../../lib/archive/store";
import ImageJobs from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  if (!previewEnabled()) notFound();
  let c;
  try {
    c = await archiveContext();
  } catch (e) {
    if (e instanceof Error && e.message === "UNAUTHORIZED") redirect("/login?next=/images");
    throw e;
  }
  if (!c.canEdit) notFound();
  return <ImageJobs />;
}
