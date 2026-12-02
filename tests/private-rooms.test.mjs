import assert from "node:assert/strict";
import test from "node:test";
import { ownsPrivateRooms, requirePrivateRoomOwner } from "../lib/archive/private-rooms.ts";

test("private rooms admit one stable account, independently of admin role or past grants", () => {
  const owner = { id: "57c8fc58-c11d-409b-a0dd-cfe5df92b7b3" };
  assert.equal(ownsPrivateRooms(owner), true);
  requirePrivateRoomOwner(owner);
  for (const id of ["", "other-admin", "local-preview", "former-grantee", "editor"]) {
    const other = { id, admin: true, canEdit: true, approved: true, ownerId: owner.id };
    assert.equal(ownsPrivateRooms(other), false);
    assert.throws(() => requirePrivateRoomOwner(other), /PRIVATE_ROOM/);
  }
});
