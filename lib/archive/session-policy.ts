export async function sessionAndPolicy<User, Policy>(
  hasSession: boolean,
  readUser: () => Promise<User | null>,
  readPolicy: () => Promise<Policy>,
) {
  if (!hasSession) throw Error("UNAUTHORIZED");
  const userRead = readUser();
  const policyRead = readPolicy();
  // Observe failures even when the caller exits on a missing or expired session.
  void policyRead.catch(() => {});
  const user = await userRead;
  if (!user) throw Error("UNAUTHORIZED");
  return { user, policy: await policyRead };
}
