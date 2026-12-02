import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default function Page() {
  redirect("https://monitor.auspex-ai.cn/");
}
