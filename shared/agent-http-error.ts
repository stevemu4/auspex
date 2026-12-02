export async function readAgentHttpError(response: Response) {
  const text = await response.text();
  let payload: { error?: unknown; code?: unknown } = {};
  try {
    payload = JSON.parse(text) || {};
  } catch {
    // EdgeOne startup errors are HTML, not the Agent's JSON response.
  }
  const platformCode = text.match(/\(Code:\s*([A-Z_]+)\)/)?.[1];
  const code =
    typeof payload.code === "string"
      ? payload.code
      : platformCode || `AGENT_HTTP_${response.status}`;
  const message =
    code === "INTERNAL_CLOUD_FUNCTION_NOT_READY"
      ? "方案生成服务暂时启动失败，请稍后重试"
      : typeof payload.error === "string"
        ? payload.error
        : `方案生成服务暂不可用（HTTP ${response.status}）`;
  return { message, code, retryable: response.status >= 500 || response.status === 401 };
}
