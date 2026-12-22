// Matches palette() in packaging_ai.py. A background can dominate a photo,
// so use color as a bounded bonus and never as an exclusion criterion.
const colors = [
  /粉色|粉红|粉系|樱花粉|浅粉|淡粉|桃粉|玫粉/,
  /(?<!粉)红色|红绿|绿红|红白|红黑|大红|正红|酒红|朱红/,
  /橙色|橘色|橙黄|橙红/,
  /黄色|金黄|明黄|橙黄|奶黄|淡黄/,
  /绿色|绿系|红绿|绿红|蓝绿|绿白|墨绿|薄荷绿|草绿/,
  /蓝色|蓝系|蓝绿|蓝白|天蓝|浅蓝|深蓝|海蓝/,
  /紫色|紫系|淡紫|蓝紫|浅紫|深紫/,
  /黑色|黑白|白黑|红黑|纯黑/,
  /白色|黑白|白黑|红白|蓝白|绿白|纯白/,
];
export function colorBonus(query: string, palette: number[]) {
  const weights = colors.flatMap((re, i) =>
    re.test(query) ? [Math.sqrt(Math.min(1, palette[i] / 180))] : [],
  );
  if (!weights.length) return 0;
  return 0.075 * Math.min(...weights);
}
