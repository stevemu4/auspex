import { guardedAuthBody, authError } from "../guard";
import { withInvite } from "../../../../shared/account-guards";
import { atomicBlobStore } from "../../../../shared/atomic-blob-store";
import { isAdminEmail } from "../../../admin-auth";
import { NextResponse } from "next/server";
import {
  createPasswordSalt,
  createSession,
  hashPassword,
  isValidEmail,
  isValidPassword,
  normalizeEmail,
} from "../../../app-auth";
import { createStoredUser } from "../../../platform-storage";

type RegisterBody = {
  email?: unknown;
  password?: unknown;
  inviteCode?: unknown;
};

export async function POST(request: Request) {
  let body: RegisterBody;
  try {
    body = await guardedAuthBody(request, "register");
  } catch (e) {
    return authError(e);
  }

  const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
  const password = typeof body.password === "string" ? body.password : "";

  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "请输入有效的邮箱地址" }, { status: 400 });
  }
  if (!isValidPassword(password)) {
    return NextResponse.json({ error: "密码需要 8–128 个字符" }, { status: 400 });
  }

  try {
    const salt = createPasswordSalt();
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    await withInvite(
      atomicBlobStore(),
      typeof body.inviteCode === "string" ? body.inviteCode.trim() : "",
      email,
      async () => {
        if (await isAdminEmail(email)) throw Error("INVITE_INVALID");
        const created = await createStoredUser({
          id,
          email,
          passwordSalt: salt,
          passwordHash: await hashPassword(password, salt),
          failedLoginCount: 0,
          lockedUntil: null,
          createdAt: now,
          updatedAt: now,
        });
        if (!created) throw Error("ACCOUNT_EXISTS");
      },
    );
    await createSession({ id, email, displayName: email.split("@")[0] || email });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) {
    return authError(e);
  }
}
