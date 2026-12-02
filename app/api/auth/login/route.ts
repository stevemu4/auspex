import { verifyAccountLogin } from "../../../../shared/account-guards";
import { atomicBlobStore } from "../../../../shared/atomic-blob-store";
import { guardedAuthBody, authError } from "../guard";
import { NextResponse } from "next/server";
import {
  createSession,
  createPasswordSalt,
  hashPassword,
  isValidEmail,
  isValidPassword,
  normalizeEmail,
  passwordsMatch,
} from "../../../app-auth";
import { getStoredUser } from "../../../platform-storage";

type LoginBody = {
  email?: unknown;
  password?: unknown;
};

export async function POST(request: Request) {
  let body: LoginBody;
  try {
    body = await guardedAuthBody(request, "login");
  } catch (e) {
    return authError(e);
  }

  const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
  const password = typeof body.password === "string" ? body.password : "";
  if (!isValidEmail(email) || !isValidPassword(password)) {
    return NextResponse.json({ error: "邮箱或密码不正确" }, { status: 401 });
  }

  try {
    const user = await getStoredUser(email);

    const valid = await verifyAccountLogin(atomicBlobStore(), email, async () => {
      if (!user) {
        await hashPassword(password, createPasswordSalt());
        return false;
      }
      return passwordsMatch(password, user.passwordSalt, user.passwordHash);
    });
    if (!valid || !user || user.disabled)
      return NextResponse.json({ error: "邮箱或密码不正确" }, { status: 401 });
    await createSession(
      {
        id: user.id,
        email: user.email,
        displayName: user.email.split("@")[0] || user.email,
      },
      user.authVersion ?? 0,
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    return authError(e);
  }
}
