self.onmessage = async (e: MessageEvent<{ mode: "daily" | "xlsx"; files: File[] }>) => {
  try {
    const { mode, files } = e.data;
    const result =
      mode === "daily"
        ? await (await import("../../lib/uplift/aggregate-file")).readAggregate(files[0])
        : await (
            await import("../../lib/uplift/import")
          ).readSales(files, (message) => self.postMessage({ message }));
    self.postMessage({ result: { summary: result.summary, months: result.months } });
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : "解析失败，请核对文件格式。" });
  }
};
