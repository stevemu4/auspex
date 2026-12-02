/**
 * 可选音效：纸张滑动 / 金属轻响。全部用 WebAudio 即时合成，无音频素材。
 * 只在用户主动开启后创建 AudioContext；默认静音。
 */
export interface ArchiveSound {
  slide: () => void;
  tick: () => void;
  thud: () => void;
  dispose: () => void;
}

export function createArchiveSound(): ArchiveSound | null {
  if (typeof window === "undefined") return null;
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  const ctx = new Ctor();

  const burst = (duration: number, freq: number, q: number, gain: number, sweepTo?: number) => {
    if (ctx.state === "suspended") void ctx.resume();
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = q;
    const t = ctx.currentTime;
    filter.frequency.setValueAtTime(freq, t);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.03, duration / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(t);
    src.stop(t + duration + 0.02);
  };

  return {
    slide: () => burst(0.34, 900, 0.8, 0.07, 2600),
    tick: () => burst(0.05, 3800, 4, 0.035),
    thud: () => burst(0.16, 260, 1.2, 0.09, 140),
    dispose: () => void ctx.close(),
  };
}
