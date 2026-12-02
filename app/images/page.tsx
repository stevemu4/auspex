import { notFound } from "next/navigation";
import { archiveContext } from "../../lib/archive/access";
import { previewEnabled } from "../../lib/archive/store";
import ImageJobs from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  if (!previewEnabled()) notFound();
  const c = await archiveContext();
  if (!c.canEdit) notFound();
  return <ImageJobs />;
}
