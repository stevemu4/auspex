import { traced } from "../../lib/archive/telemetry";
import { archivePageContext } from "../archive-ui/server";
import { CabinetProvider } from "../archive-ui/cabinet-directory";
import { ArchiveLogin } from "../archive-ui/archive-app";
import { previewEnabled } from "../../lib/archive/store";
import { visionConfigured } from "../../lib/archive/model";
import { ownsPrivateRooms } from "../../lib/archive/private-rooms";
export const dynamic = "force-dynamic";
export default async function CabinetLayout({ children }: { children: React.ReactNode }) {
  return traced("cabinet-layout", async () => {
    const ctx = await archivePageContext();
    if (!ctx) return <ArchiveLogin />;
    const directory = await ctx.repo.cabinetDirectory().catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : "";
      const code =
        /^DATABASE_(RESOURCE_ISOLATED|AUTH_FAILED|UNAVAILABLE|RESPONSE_INVALID|CONFIG_INCOMPLETE|BACKEND_INVALID|REQUEST_FAILED_[0-9]{3})$/.test(
          msg,
        )
          ? msg
          : "UNAVAILABLE";
      console.error(JSON.stringify({ component: "cabinet", op: "directory", code }));
      return null;
    });
    return (
      <CabinetProvider
        key={ctx.user.id}
        directory={directory}
        viewer={{
          displayName: ctx.user.displayName,
          email: ctx.user.email,
          isAdmin: ctx.admin,
          canEditArchive: ctx.canEdit,
          privateRooms: ownsPrivateRooms(ctx.user),
        }}
        preview={previewEnabled()}
        model={!previewEnabled() && !!process.env.RBB_KEY}
        vision={visionConfigured()}
        updatedAt={directory?.updatedAt ?? 0}
      >
        {children}
      </CabinetProvider>
    );
  });
}
