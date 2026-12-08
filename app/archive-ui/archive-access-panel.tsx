"use client";
import { useEffect, useState } from "react";
import type { SharingPolicy } from "../../lib/archive/sharing";
import s from "./archive-access-panel.module.css";
type View = {
  policy: SharingPolicy | null;
  users: { id: string; email: string }[];
  cases: { id: string; brandName: string; title: string }[];
  owner?: { email: string };
};
export function ArchiveAccessPanel() {
  const [data, setData] = useState<View | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [selection, setSelection] = useState<"all" | "selected">("selected"),
    [ids, setIds] = useState<string[]>([]),
    [account, setAccount] = useState(""),
    [confirmRevokeEditorId, setConfirmRevokeEditorId] = useState(""),
    [confirmShareAll, setConfirmShareAll] = useState(false);
  const [caseQuery, setCaseQuery] = useState("");
  const filteredCases = (data?.cases || []).filter((item) =>
    (item.brandName + " " + item.title).toLowerCase().includes(caseQuery.trim().toLowerCase()),
  );
  const groups = [...new Set(filteredCases.map((item) => item.brandName))].sort((a, b) =>
    a.localeCompare(b, "zh"),
  );
  const apply = (value: View) => {
    setData(value);
    setSelection(value.policy?.selection || "selected");
    setIds(value.policy?.caseIds || []);
    setAccount("");
    setConfirmRevokeEditorId("");
    setConfirmShareAll(false);
  };
  useEffect(() => {
    let active = true;
    fetch("/api/archive/access", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        return d;
      })
      .then((d) => {
        if (active) apply(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  async function save(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/archive/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, version: data?.policy?.version || 0 }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      apply(d);
      setNotice("权限已保存，后续请求立即按新权限检查。");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={s.panel} aria-labelledby="archive-access-title">
      <header>
        <div>
          <small>ARCHIVE ACCESS</small>
          <h2 id="archive-access-title">案例库共享与编辑权限</h2>
        </div>
        <span className={s.badge}>登录后阅览</span>
      </header>
      <p>
        档案柜、竞品日历、对比台与问询共用案例库。分析方案、历史及归档方案仅本人可见；普通用户不能修改公共材料。
      </p>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!data ? (
        <p>正在读取权限…</p>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (selection === "all" && data.policy?.selection !== "all" && !confirmShareAll) {
                setConfirmShareAll(true);
                return;
              }
              void save({ action: "sharing", selection, caseIds: ids });
            }}
          >
            <h3>共享范围</h3>
            <p>
              来源账号：{data.owner?.email || "当前管理员"} · {data.cases.length} 份案例
            </p>
            <label>
              <input
                type="radio"
                name="selection"
                checked={selection === "all"}
                onChange={() => setSelection("all")}
                disabled={busy}
              />
              全部案例，包括以后新增的案例
            </label>
            <label>
              <input
                type="radio"
                name="selection"
                checked={selection === "selected"}
                onChange={() => setSelection("selected")}
                disabled={busy}
              />
              仅共享我勾选的案例
            </label>
            {selection === "selected" && (
              <div className={s.casePicker}>
                <input
                  aria-label="搜索共享案例"
                  type="search"
                  placeholder="搜索品牌或案例标题"
                  value={caseQuery}
                  onChange={(event) => setCaseQuery(event.target.value)}
                />
                <p>
                  已选 {ids.length} 份 · 当前显示 {filteredCases.length} 份
                </p>
                <div className={s.cases}>
                  {groups.map((brand) => {
                    const rows = filteredCases.filter((item) => item.brandName === brand),
                      all = rows.every((item) => ids.includes(item.id));
                    return (
                      <fieldset key={brand}>
                        <legend>
                          {brand} · {rows.length}
                        </legend>
                        <button
                          type="button"
                          className={s.groupToggle}
                          disabled={busy}
                          onClick={() =>
                            setIds(
                              all
                                ? ids.filter((id) => !rows.some((item) => item.id === id))
                                : [...new Set([...ids, ...rows.map((item) => item.id)])],
                            )
                          }
                        >
                          {all ? "取消当前品牌所显示案例" : "全选当前品牌所显示案例"}
                        </button>
                        {rows.map((item) => (
                          <label key={item.id}>
                            <input
                              type="checkbox"
                              checked={ids.includes(item.id)}
                              disabled={busy}
                              onChange={(event) =>
                                setIds(
                                  event.target.checked
                                    ? [...new Set([...ids, item.id])]
                                    : ids.filter((id) => id !== item.id),
                                )
                              }
                            />
                            <span>{item.title}</span>
                          </label>
                        ))}
                      </fieldset>
                    );
                  })}
                  {!filteredCases.length && <p>没有符合搜索条件的案例。</p>}
                </div>
              </div>
            )}
            <p className={s.hint}>
              共享案例的正文、图片和来源材料会向所有已登录账号开放。未共享的案例只向管理员及授权编辑者开放。
            </p>
            {confirmShareAll && (
              <p role="status">
                确认将全部 {data.cases.length} 份案例（含未来新增案例）开放给所有已登录账号？
              </p>
            )}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="submit" disabled={busy}>
                {busy
                  ? "正在保存…"
                  : confirmShareAll
                    ? "确认开放全部案例"
                    : data.policy
                      ? "保存共享范围"
                      : "启用共享案例库"}
              </button>
              {confirmShareAll && (
                <button type="button" disabled={busy} onClick={() => setConfirmShareAll(false)}>
                  取消
                </button>
              )}
            </div>
          </form>
          {data.policy && (
            <div className={s.editors}>
              <h3>授权编辑账号</h3>
              <p>编辑者可投料、修改和回验案例；不能进入管理后台、分配权限或读取他人的方案。</p>
              {(data.policy.editorIds || []).map((id) => (
                <div className={s.editor} key={id}>
                  <span>{data.users.find((u) => u.id === id)?.email || "已失效账号"}</span>
                  {confirmRevokeEditorId === id ? (
                    <span style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void save({ action: "editor", userId: id, enabled: false })}
                      >
                        确认撤销
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmRevokeEditorId("")}
                      >
                        取消
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmRevokeEditorId(id)}
                    >
                      撤销编辑权限
                    </button>
                  )}
                </div>
              ))}
              {!data.policy.editorIds.length && <p className={s.hint}>目前仅管理员可编辑。</p>}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void save({ action: "editor", userId: account, enabled: true });
                }}
              >
                <label>
                  选择已注册账号
                  <select
                    value={account}
                    onChange={(e) => setAccount(e.target.value)}
                    disabled={busy}
                  >
                    <option value="">请选择账号</option>
                    {data.users
                      .filter(
                        (u) =>
                          u.id !== data.policy?.ownerId && !data.policy?.editorIds.includes(u.id),
                      )
                      .map((u) => (
                        <option value={u.id} key={u.id}>
                          {u.email}
                        </option>
                      ))}
                  </select>
                </label>
                <button type="submit" disabled={busy || !account}>
                  授予编辑权限
                </button>
              </form>
            </div>
          )}
        </>
      )}
    </section>
  );
}
