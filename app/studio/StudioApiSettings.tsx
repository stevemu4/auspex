"use client";
import { useEffect, useState, type FormEvent } from "react";
import { emptyRates, type StudioRates } from "../../lib/studio/pricing";
type Config = {
  rates: StudioRates;
  revision: string;
  enabled: boolean;
  hasKey: boolean;
  baseUrl: string;
  sol: string;
  astra: string;
  imageModel: string;
};
const endpoint = "/api/admin/studio";
export default function StudioApiSettings() {
  const [form, setForm] = useState<Config | null>(null),
    [key, setKey] = useState(""),
    [clearKey, setClearKey] = useState(false);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint + "?view=studio", { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        if (!controller.signal.aborted) setForm(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setNotice(e.message);
      });
    return () => controller.abort();
  }, []);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, action: "studio", key, clearKey }),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result.error);
      setForm(result);
      setKey("");
      setClearKey(false);
      window.dispatchEvent(new Event("studio-config-updated"));
      setNotice("已保存，下次发送消息时生效。");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="adm-panel studio-config">
      <h2>创作室 API</h2>
      <p>使用 OpenAI 或兼容 Responses API 的服务。启用后，创作室会将新消息发送给所选供应商。</p>
      {form && (
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <label>
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              />{" "}
              启用真实 API
            </label>
            <label>
              接口地址
              <input
                type="url"
                required
                value={form.baseUrl}
                placeholder="https://api.openai.com/v1"
                onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
              />
            </label>
            <label>
              API Key
              <input
                type="password"
                autoComplete="new-password"
                maxLength={2048}
                disabled={clearKey}
                placeholder={form.hasKey ? "已配置，留空沿用" : "输入供应商 Key"}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </label>
            {form.hasKey && (
              <label>
                <input
                  type="checkbox"
                  checked={clearKey}
                  onChange={(e) => {
                    setClearKey(e.target.checked);
                    if (e.target.checked) {
                      setKey("");
                      setForm({ ...form, enabled: false });
                    }
                  }}
                />{" "}
                清除已保存的 Key
              </label>
            )}
            {(
              [
                ["sol", "首选对话模型 ID"],
                ["astra", "备选对话模型 ID"],
                ["imageModel", "生图工具模型 ID"],
              ] as const
            ).map(([field, label]) => (
              <label key={field}>
                {label}
                <input
                  required
                  value={form[field]}
                  onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                />
              </label>
            ))}
            <h3>费用预估单价</h3>
            <p>
              输入、输出按人民币元／百万
              Token，生图按元／张。按供应商约定填写；留空时，内置官方文字模型沿用本站预算参考价，其余显示待计价。
            </p>
            {(
              [
                ["solInput", "首选模型输入"],
                ["solOutput", "首选模型输出"],
                ["astraInput", "备选模型输入"],
                ["astraOutput", "备选模型输出"],
                ["image", "每张图片"],
              ] as const
            ).map(([k, label]) => (
              <label key={k}>
                {label}
                <input
                  type="number"
                  min="0"
                  max="100000"
                  step="any"
                  value={form.rates?.[k] ?? ""}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      rates: {
                        ...emptyRates,
                        ...form.rates,
                        [k]: e.target.value === "" ? null : Number(e.target.value),
                      },
                    })
                  }
                />
              </label>
            ))}
            <button className="adm-button adm-primary">保存 API 配置</button>
          </fieldset>
        </form>
      )}
      <p role="status">
        {notice || (!form ? "读取配置中…" : "Key 仅保存在服务端。用量见本页的调用记录。")}
      </p>
    </section>
  );
}
