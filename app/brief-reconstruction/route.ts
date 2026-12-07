import { onRequest } from "../../agents/brief-reconstruction/index";
import { companyDb } from "../../shared/company-postgres";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const conversation = request.headers.get("Makers-Conversation-Id") || "";
  if (!request.headers.get("Authorization")?.startsWith("Bearer ")) {
    return Response.json({ error: "需要任务票据", code: "TASK_TICKET_INVALID" }, { status: 401 });
  }
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > 384000) return new Response(null, { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw Error();
  } catch {
    return Response.json({ error: "请求格式不正确" }, { status: 400 });
  }
  return onRequest({
    env: process.env,
    conversation_id: conversation,
    request: { body, headers: request.headers, signal: request.signal },
    store: {
      async getMessages() {
        return companyDb().unsafe(
          "SELECT content FROM public.company_checkpoints WHERE conversation_id=$1 ORDER BY sequence_id",
          [conversation],
        );
      },
      async appendMessage(message) {
        if (typeof message.content !== "string" || message.conversationId !== conversation)
          throw Error("INVALID_CHECKPOINT");
        await companyDb().unsafe(
          "INSERT INTO public.company_checkpoints(conversation_id,content) VALUES ($1,$2)",
          [conversation, message.content],
        );
      },
    },
  });
}
