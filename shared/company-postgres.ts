import postgres from "postgres";
let pool: ReturnType<typeof postgres> | undefined;
export function companyDb() {
  const socket = process.env.AUSPEX_PG_SOCKET;
  if (!socket?.startsWith("/")) throw Error("COMPANY_DATABASE_SOCKET_REQUIRED");
  return (pool ??= postgres({
    path: socket,
    database: "auspex_trial_20261203",
    username: "auspex_app",
    max: 4,
    idle_timeout: 15,
    connect_timeout: 5,
    onnotice: () => {},
  }));
}
