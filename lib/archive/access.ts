import { authTiming } from "./telemetry";
import { sessionAndPolicy } from "./session-policy";
import { getCurrentUser, sessionCookiePresent } from "../../app/app-auth";
import { isAdminEmail } from "../../app/admin-auth";
import { archiveStore, previewEnabled } from "./store";
import { readSharingPolicy, sharingRights, SharedArchiveRepository } from "./sharing";
import { NextResponse } from "next/server";
import { assertSameOrigin } from "./origin";
import { assertArchiveWritable } from "./maintenance";
export async function archiveContext() {
  const preview = previewEnabled();
  const hasSession = preview || (await sessionCookiePresent());
  if (!hasSession) throw Error("UNAUTHORIZED");
  const store = archiveStore();
  const previewRole = preview ? process.env.AUSPEX_PREVIEW_ROLE || "admin" : "";
  const { user, policy } = await sessionAndPolicy(
    hasSession,
    () =>
      preview
        ? Promise.resolve({
            id: previewRole === "admin" ? "local-preview" : `local-preview-${previewRole}`,
            email: "preview@example.invalid",
            displayName:
              previewRole === "reader"
                ? "普通阅览账号"
                : previewRole === "editor"
                  ? "授权编辑账号"
                  : "本地预览",
          })
        : authTiming(getCurrentUser),
    () => readSharingPolicy(store),
  );
  const admin = preview
    ? previewRole === "admin"
    : await authTiming(() => isAdminEmail(user.email));
  const { canEdit, ownerId } = sharingRights(user.id, admin, policy);
  return {
    user,
    admin,
    canEdit,
    ownerId,
    policy,
    store,
    repo: new SharedArchiveRepository(store, ownerId, user.id, canEdit, policy),
  };
}
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-AUSPEX-Storage-Revision": "unattended-20261102-2",
    },
  });
}
export function failure(e: unknown) {
  const code = e instanceof Error ? e.message : "";
  if (code.startsWith("INVALID_FIELDS:")) {
    const detail = code.slice("INVALID_FIELDS:".length).trim();
    return json({ error: detail || "请检查必填项是否完整且格式正确", code: "INVALID_FIELDS" }, 400);
  }
  if (code === "DATABASE_RESOURCE_ISOLATED") {
    return json({ error: "云数据库服务已暂停，资料暂时无法读取，请联系管理员恢复服务", code }, 503);
  }
  if (
    /^DATABASE_(?:CONFIG_INCOMPLETE|BACKEND_INVALID|AUTH_FAILED|UNAVAILABLE|RESPONSE_INVALID|REQUEST_FAILED_[0-9]{3})$/.test(
      code,
    )
  ) {
    return json({ error: "资料库暂时无法读取，请稍后重试", code }, 503);
  }
  const messages: Record<string, [number, string]> = {
    CLOUD_DISPATCH_FAILED: [503, "任务已保留，但云端启动失败，请稍后重试或立即推进一步"],
    UNAUTHORIZED: [401, "请先登录"],
    ARCHIVE_READ_ONLY: [403, "当前账号仅可阅览，请联系管理员授予编辑权限"],
    ARCHIVE_MAINTENANCE: [503, "正在迁移资料，暂时停止保存，请稍后重试；已保存内容仍可阅读"],
    PRIVATE_ROOM: [403, "当前账号无权访问"],
    FORBIDDEN: [403, "需要管理员权限"],
    INVALID_IMPORT: [400, "导入包格式无效，请检查编号、日期、来源和字段"],
    IMPORT_CONFLICT: [409, "相同编号已有不同版本，请先复核；原案卷未被覆盖"],
    NOT_FOUND: [404, "内容不存在"],
    PHASE_DATE_CONFLICT: [409, "多阶段案卷请按阶段核对日期，不能覆盖原始时间线"],
    VERSION_CONFLICT: [409, "记录已被其他操作修改，请刷新后重试"],
    REVERSE_RESULT_UNKNOWN: [
      409,
      "上次反推结果无法恢复，费用待核。已停止重试，请核对用量后再决定是否重新生成。",
    ],
    REVERSE_IN_PROGRESS: [409, "此反推请求已开始，请稍后使用同一请求重试保存"],
    REVERSE_ATTEMPT_FAILED: [409, "此反推请求已失败，请明确发起新请求；不会自动重复调用模型"],
    REVERSE_SAVE_PENDING: [
      409,
      "分析结果已保留，案卷正在被编辑；请使用同一请求重试保存，不会重复计费",
    ],
    INGEST_BUSY: [409, "材料仍在处理中，请稍后在当前表单重试"],
    INGEST_INPUT_CHANGED: [409, "重试时请保留原材料；更换材料请重新打开投料窗口"],
    PLAN_SNAPSHOT_CONFLICT: [409, "方案归属存在冲突，已停止读取，请联系管理员核对"],
    REQUEST_CONFLICT: [409, "请求编号已被使用"],
    PLAN_STALE: [409, "回退计划已过期，请重新生成"],
    REVERSE_EVIDENCE: [
      409,
      "原文含取消/延期/未执行表述，不能按已执行或预告入库；如需保留，请把阶段标为待复核",
    ],
    INVALID_FIELDS: [400, "请检查本表单的必填项和输入格式"],
    INVALID_ID: [400, "编号无效"],
    INVALID_URL: [400, "链接地址不受支持"],
    GLOBAL_SPEND_CAP: [429, "今日全站模型预算已用完"],
    SPEND_LEDGER_UNAVAILABLE: [503, "费用台账暂不可用，已停止付费调用"],
    DEEPSEEK_BALANCE_EXHAUSTED: [429, "模型余额不足，已暂停付费步骤"],
    QUOTA_EXCEEDED: [429, "今日投料额度已用完"],
    INCOMPLETE_ARCHIVE: [503, "部分案卷未能核对，请重试"],
    IMAGE_DISABLED: [503, "尚未配置图片识别模型，请先粘贴文字"],
    IMAGE_TOO_LARGE: [413, "单张图片请控制在 4 MB 内"],
    INVALID_IMAGE: [400, "仅支持有效的 PNG、JPEG、WebP 图片"],
    REVERSE_NOT_READY: [400, "至少需要三份证据与已确认事实"],
    MODEL_NOT_CONFIGURED: [503, "尚未配置模型服务"],
    MODEL_SCHEMA: [502, "模型输出未通过校验，请重试"],
    COMPARE_LIMIT: [400, "最多选择三份案卷"],
    PLAN_LIMIT: [400, "本案卷已保存 100 份方案，请另建案卷"],
    CROSS_ORIGIN: [403, "请求来源无效"],
  };
  const [status, error] = messages[code] || [500, "操作未完成，请稍后重试；已保存的内容不会丢失"];
  return json({ error, code: messages[code] ? code : "REQUEST_FAILED" }, status);
}
export function sameOrigin(request: Request) {
  assertSameOrigin(request);
  assertArchiveWritable();
}
