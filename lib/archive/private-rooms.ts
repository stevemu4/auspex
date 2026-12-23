// Account IDs come from the verified server session. Role and sharing grants do not confer access.
const ownerAccountId = "57c8fc58-c11d-409b-a0dd-cfe5df92b7b3";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function configuredMembers(env: Record<string, string | undefined> = process.env): Set<string> {
  const raw = env.AUSPEX_PRIVATE_ROOM_MEMBER_IDS?.trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter((id) => UUID_PATTERN.test(id)),
  );
}

function localPreviewPrivateRoomsEnabled(env: Record<string, string | undefined> = process.env) {
  return (
    env.NODE_ENV === "development" &&
    env.AUSPEX_LOCAL_PREVIEW === "1" &&
    env.AUSPEX_PREVIEW_PRIVATE_ROOMS === "1"
  );
}

export function ownsPrivateRooms(
  user: { id: string },
  env: Record<string, string | undefined> = process.env,
) {
  if (user.id === ownerAccountId) return true;
  if (localPreviewPrivateRoomsEnabled(env) && user.id === "local-preview") return true;
  return configuredMembers(env).has(user.id);
}

export function requirePrivateRoomOwner(
  user: { id: string },
  env: Record<string, string | undefined> = process.env,
) {
  if (!ownsPrivateRooms(user, env)) throw Error("PRIVATE_ROOM");
}
