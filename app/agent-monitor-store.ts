import { getStore } from "../shared/company-blob.ts";
import { previewEnabled, FileObjectStore } from "../lib/archive/store";
import { updateState, type MonitorState, type Packet } from "../shared/agent-monitor";
const KEY = "agent-monitor/v1/state.json";
function store() {
  if (previewEnabled()) {
    const local = new FileObjectStore(".archive-preview/agent-monitor");
    return { get: () => local.get<MonitorState>(KEY), put: (s: MonitorState) => local.put(KEY, s) };
  }
  const cloud = getStore("auspex-data");
  return {
    get: async () =>
      (await cloud.get(KEY, { type: "json", consistency: "strong" })) as MonitorState | null,
    put: (s: MonitorState) => cloud.setJSON(KEY, s),
  };
}
export async function readMonitor() {
  return store().get();
}
export async function writeMonitor(packet: Packet) {
  const s = store();
  const before = await s.get();
  const state = updateState(before, packet);
  if (state !== before) await s.put(state);
  return { receivedAt: state.receivedAt, observedAt: state.packet.observedAt };
}
