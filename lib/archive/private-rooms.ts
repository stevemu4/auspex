// Account IDs come from the verified server session. Role and sharing grants do not confer access.
const ownerAccountId = "57c8fc58-c11d-409b-a0dd-cfe5df92b7b3";

export function ownsPrivateRooms(user: { id: string }) {
  return user.id === ownerAccountId;
}

export function requirePrivateRoomOwner(user: { id: string }) {
  if (!ownsPrivateRooms(user)) throw Error("PRIVATE_ROOM");
}
