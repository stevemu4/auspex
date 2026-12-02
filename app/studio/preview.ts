import type { Settings } from "./settings";
export type Palette = "lime" | "pink" | "blue" | "orange";
export type Poster = {
  title: string;
  fruit: string;
  palette: Palette;
  shape: "portrait" | "landscape" | "square";
  scale: number;
  space: boolean;
};
export type Turn = {
  api?: { turnId: string; revision: string; images: string[]; actualModel: string };
  settings?: Settings;
  prompt: string;
  reply: string;
  poster?: Poster;
  fruit: string;
  title: string;
};
export const sample: Poster = {
  title: "青柠放个假",
  fruit: "青柠",
  palette: "lime",
  shape: "portrait",
  scale: 1,
  space: false,
};
const themes = (fruit: string) => [fruit + "放个假", "把清爽带走", "今天碰个杯"];
export function previewReply(prompt: string, turns: Turn[], settings: Settings): Turn {
  const prior = turns.at(-1);
  const previous = turns.findLast((turn) => turn.poster)?.poster;
  const fruit =
    prompt.match(/香水柠檬|青柠|柠檬|芭乐|草莓|白桃|青提|葡萄|柚子|橙子|西瓜|荔枝|抹茶/)?.[0] ||
    prior?.fruit ||
    sample.fruit;
  const choices = themes(fruit);
  const direction = prompt.match(/第([一二三123])(?:个|种|版|条)?/);
  const index = direction ? "一二三".indexOf(direction[1]) : -1;
  const quoted = prompt.match(
    /(?:标题|主题)(?:换成|改为|改成|用|写|叫)?[「“"]([^」”"\n]{1,16})[」”"]/,
  );
  const title =
    quoted?.[1] ||
    (direction
      ? choices[index >= 0 ? index : Number(direction[1]) - 1]
      : fruit === prior?.fruit
        ? prior.title
        : choices[0]);
  const editing = Boolean(
    previous &&
      /改图|放大|缩小|大一点|小一点|换成|改成|改为|换个颜色|背景|色调|配色|留白|留出|留空|留位置|横版|竖版|正方形|方图/.test(
        prompt,
      ),
  );
  const imagePrompt =
    editing ||
    /生图|出图|画[一张幅个]|做[一张幅个].*图|(?:生成|做|出|画|给我).*(?:海报|图像|图片|插画|主视觉)|海报草图/.test(
      prompt,
    );
  if (settings.output === "text" && imagePrompt) {
    return {
      settings,
      prompt,
      fruit,
      title,
      reply:
        "画面构想：以「" +
        title +
        "」为标题，让" +
        fruit +
        "饮品作为主角，顶部留出标题空间。需要海报样稿时，可以将输出切换为「生图」。",
    };
  }
  if (settings.output === "image" || (settings.output === "auto" && imagePrompt)) {
    const base = previous || sample;
    let palette: Palette =
      fruit === previous?.fruit
        ? base.palette
        : /芭乐|草莓|白桃|荔枝/.test(fruit)
          ? "pink"
          : /橙|柚/.test(fruit)
            ? "orange"
            : "lime";
    if (/蓝|冷色/.test(prompt)) palette = "blue";
    else if (/粉|玫红/.test(prompt)) palette = "pink";
    else if (/橙|暖色/.test(prompt)) palette = "orange";
    else if (/绿/.test(prompt)) palette = "lime";
    const shape = /横版|横图|横向/.test(prompt)
      ? "landscape"
      : /正方形|方图/.test(prompt)
        ? "square"
        : /竖版|竖图/.test(prompt)
          ? "portrait"
          : base.shape;
    const scale = /放大|大一点/.test(prompt)
      ? Math.min(1.4, base.scale + 0.2)
      : /缩小|小一点/.test(prompt)
        ? Math.max(0.6, base.scale - 0.2)
        : base.scale;
    const space = /去掉留白|取消留白/.test(prompt)
      ? false
      : /留白|留出|留空|留位置/.test(prompt) || base.space;
    return {
      settings,
      prompt,
      fruit,
      title,
      reply: "《" + title + "》的本地海报样稿。可以继续改配色、杯子大小或画幅。",
      poster: { title, fruit, palette, shape, scale, space },
    };
  }
  let reply: string;
  if (/主题|方向|创意|想法|策划/.test(prompt) && !direction)
    reply =
      "给" +
      fruit +
      "上新试三个方向。\n\n① " +
      choices[0] +
      "　把午休时走出办公室的那一刻拍成主视觉。\n② " +
      choices[1] +
      "　让杯子出现在骑车、散步、等车的日常场景。\n③ " +
      choices[2] +
      "　用两杯轻碰的动作，拍一张朋友视角的海报。";
  else if (/文案|标语|标题|一句话|短一点|精简|第[一二三123]/.test(prompt))
    reply =
      "沿着「" +
      title +
      "」这个方向，可以这样写：\n\n今天的快乐很具体。\n是手里这杯" +
      fruit +
      "，也是和你碰杯的这一刻。";
  else
    reply =
      "本地预览提供上新主题、文案和海报样稿。可以试试「给" +
      fruit +
      "想三个上新主题」，或将输出切换为「生图」画一张示例。";
  return { settings, prompt, reply, fruit, title };
}
