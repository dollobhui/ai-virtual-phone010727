type RgbColor = { r: number; g: number; b: number };
type CssColor = RgbColor & { a: number };

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function parseCssColor(value: string): CssColor | null {
  const normalized = value.trim();
  const commaRgb = normalized.match(
    /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i,
  );
  const spaceRgb = normalized.match(
    /rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+%?))?\s*\)/i,
  );
  const rgb = commaRgb || spaceRgb;
  if (rgb) {
    const rawAlpha = rgb[4];
    const alpha = rawAlpha?.endsWith("%")
      ? Number(rawAlpha.slice(0, -1)) / 100
      : Number(rawAlpha ?? 1);
    return {
      r: clampChannel(Number(rgb[1])),
      g: clampChannel(Number(rgb[2])),
      b: clampChannel(Number(rgb[3])),
      a: Math.max(0, Math.min(1, alpha)),
    };
  }

  const srgb = normalized.match(
    /color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)/i,
  );
  if (srgb) {
    const rawAlpha = srgb[4];
    const alpha = rawAlpha?.endsWith("%")
      ? Number(rawAlpha.slice(0, -1)) / 100
      : Number(rawAlpha ?? 1);
    return {
      r: clampChannel(Number(srgb[1]) * 255),
      g: clampChannel(Number(srgb[2]) * 255),
      b: clampChannel(Number(srgb[3]) * 255),
      a: Math.max(0, Math.min(1, alpha)),
    };
  }

  const hex = normalized.match(/^#([\da-f]{3,8})$/i)?.[1];
  if (!hex) return null;
  const expanded = hex.length <= 4
    ? hex.split("").map((part) => part + part).join("")
    : hex;
  return {
    r: parseInt(expanded.slice(0, 2), 16),
    g: parseInt(expanded.slice(2, 4), 16),
    b: parseInt(expanded.slice(4, 6), 16),
    a: expanded.length >= 8 ? parseInt(expanded.slice(6, 8), 16) / 255 : 1,
  };
}

function colorBrightness(color: RgbColor): number {
  return 0.299 * color.r + 0.587 * color.g + 0.114 * color.b;
}

function composite(foreground: CssColor, background: RgbColor): RgbColor {
  return {
    r: foreground.r * foreground.a + background.r * (1 - foreground.a),
    g: foreground.g * foreground.a + background.g * (1 - foreground.a),
    b: foreground.b * foreground.a + background.b * (1 - foreground.a),
  };
}

function toHex(color: RgbColor): string {
  return `#${[color.r, color.g, color.b]
    .map((channel) => clampChannel(channel).toString(16).padStart(2, "0"))
    .join("")}`;
}

function firstBackgroundImageUrl(backgroundImage: string): string | null {
  return backgroundImage.match(/url\(\s*["']?(.+?)["']?\s*\)/i)?.[1] || null;
}

function firstGradientColor(backgroundImage: string): CssColor | null {
  if (!/(?:linear|radial)-gradient\(/i.test(backgroundImage)) return null;
  const gradient = backgroundImage.match(/rgba?\([^)]*\)|#[\da-f]{3,8}/i)?.[0];
  return gradient ? parseCssColor(gradient) : null;
}

// 图片采样缓存：上限 24 条，LRU 淘汰最久未用；缓存 Promise 以便在途去重。
// 长 data URL 不作键直接留存（会把整张图钉在内存里），改用长度 + 全串
// cyrb53 哈希作键；短 URL 直接作键。失败结果不留缓存，下次可重试。
const SAMPLE_CACHE_LIMIT = 24;
const sampleCache = new Map<string, Promise<RgbColor | null>>();

function sampleCacheKey(url: string): string {
  if (url.length <= 2048) return url;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < url.length; i += 1) {
    const ch = url.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `long:${url.length}:${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}`;
}

function sampleImageColor(url: string): Promise<RgbColor | null> {
  const key = sampleCacheKey(url);
  const cached = sampleCache.get(key);
  if (cached) {
    // 命中刷新 LRU 顺序
    sampleCache.delete(key);
    sampleCache.set(key, cached);
    return cached;
  }
  const pending = loadSampleImageColor(url);
  sampleCache.set(key, pending);
  while (sampleCache.size > SAMPLE_CACHE_LIMIT) {
    const oldest = sampleCache.keys().next().value;
    if (oldest === undefined) break;
    sampleCache.delete(oldest);
  }
  void pending.then((color) => {
    if (!color && sampleCache.get(key) === pending) sampleCache.delete(key);
  });
  return pending;
}

/** 采样图片上部 40% 区域（状态栏所在位置）的平均颜色。 */
function loadSampleImageColor(url: string): Promise<RgbColor | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const size = 50;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) { resolve(null); return; }
      ctx.drawImage(img, 0, 0, size, size);
      const sampleH = Math.round(size * 0.4);
      let data: Uint8ClampedArray;
      try {
        data = ctx.getImageData(0, 0, size, sampleH).data;
      } catch {
        resolve(null);
        return;
      }
      let red = 0;
      let green = 0;
      let blue = 0;
      let weight = 0;
      for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3] / 255;
        red += (data[i] * alpha) + (255 * (1 - alpha));
        green += (data[i + 1] * alpha) + (255 * (1 - alpha));
        blue += (data[i + 2] * alpha) + (255 * (1 - alpha));
        weight += 1;
      }
      resolve(weight > 0 ? { r: red / weight, g: green / weight, b: blue / weight } : null);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** 保留亮度检测 API，供旧调用方使用。 */
export async function detectImageBrightness(url: string): Promise<"light" | "dark"> {
  const color = await sampleImageColor(url);
  return colorBrightness(color || { r: 248, g: 247, b: 242 }) < 128 ? "dark" : "light";
}

/**
 * 检测任意 DOM 元素的视觉背景颜色。
 * 依次检查 background-image（URL）和 background-color。
 */
async function detectElementColor(
  el: HTMLElement,
  style: CSSStyleDeclaration = getComputedStyle(el),
): Promise<RgbColor | null> {
  const backgroundColor = parseCssColor(style.backgroundColor);
  const solidBackground = backgroundColor && backgroundColor.a > 0
    ? composite(backgroundColor, { r: 255, g: 255, b: 255 })
    : null;

  // 1. 优先检测背景图片
  const bgImage = style.backgroundImage;
  const imageUrl = firstBackgroundImageUrl(bgImage);
  if (imageUrl) {
    const sampled = await sampleImageColor(imageUrl);
    if (sampled) {
      // 主题壁纸使用白色 linear-gradient 作为透明度蒙层，合成后才是屏幕实际颜色。
      const overlay = firstGradientColor(bgImage);
      return overlay ? composite(overlay, sampled) : sampled;
    }
  }

  // 2. 纯 CSS 渐变没有 URL，用首个渐变色与底色合成近似顶部主色。
  const gradient = firstGradientColor(bgImage);
  if (gradient) return composite(gradient, solidBackground || { r: 255, g: 255, b: 255 });

  // 3. 检测背景色
  if (solidBackground) return solidBackground;

  return null;
}

/** 检测任意 DOM 元素的视觉背景亮度。 */
export async function detectElementTone(el: HTMLElement): Promise<"light" | "dark"> {
  const color = await detectElementColor(el);
  return colorBrightness(color || { r: 248, g: 247, b: 242 }) < 128 ? "dark" : "light";
}

/**
 * 按优先级逐个产出可见的背景候选（具体子页面 > app 容器 > workspace 兜底）。
 * 懒迭代：调用方命中第一个有颜色的候选即停，低优先级选择器不再查询，
 * 也不再为全部候选逐个读计算样式和布局。每个候选的计算样式只读一次，
 * 随候选一起交给 detectElementColor 复用；无可用背景（全透明且无图/渐变）
 * 的候选在读布局前就跳过。
 */
function* bgCandidates(
  shell: HTMLElement,
  activeApp: string | null,
): Generator<{ el: HTMLElement; style: CSSStyleDeclaration }> {
  const selectors = !activeApp
    ? ['.phone-wallpaper'] // 主页 → 壁纸
    : [
        '[class*="session-"]',        // 聊天室（z-20，最上层）
        '.reading-app-surface',        // 阅读书架/阅读器（暖黄色背景）
        '.page-body',                  // 页面内容底色（page-shell 自身通常透明）
        '.page-shell',                 // 设置/外观/资源库
        '[class*="char-page"]',       // 角色管理
        '.chat-app',                  // 聊天 app 容器（联系人/会话列表）
        '.phone-app-pane > *',        // 任何 app 最外层容器（改进 fallback）
      ];

  const seen = new Set<HTMLElement>();
  for (const sel of selectors) {
    for (const el of Array.from(shell.querySelectorAll(sel)) as HTMLElement[]) {
      if (seen.has(el)) continue;
      seen.add(el);
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const hasImage = firstBackgroundImageUrl(style.backgroundImage) !== null
        || firstGradientColor(style.backgroundImage) !== null;
      const backgroundColor = parseCssColor(style.backgroundColor);
      if (!hasImage && !(backgroundColor && backgroundColor.a > 0)) continue;
      // 祖先 display:none（如隐藏的 app pane）时自身样式看不出来，用布局兜底
      if (el.getClientRects().length === 0) continue;
      yield { el, style };
    }
  }
}

let latestToneUpdate = 0;

/** 作废在途的状态栏检测：切换应用/主题或卸载后，旧结果不得再写回。 */
export function cancelStatusBarToneUpdate(): void {
  latestToneUpdate += 1;
}

/**
 * 检测当前可见背景的亮度并设置 --status-bar-color。
 * 由 desktop-shell 在 app 切换和 DOM 变化时调用。
 */
export async function updateStatusBarTone(shell: HTMLElement, activeApp: string | null) {
  const updateId = ++latestToneUpdate;
  const isStale = () => updateId !== latestToneUpdate;
  let color: RgbColor | null = null;
  for (const { el, style } of bgCandidates(shell, activeApp)) {
    if (isStale()) return;
    color = await detectElementColor(el, style);
    if (isStale()) return;
    if (color) break;
  }
  if (!color) {
    color = parseCssColor(getComputedStyle(document.documentElement).getPropertyValue("--c-page-body-bg"));
  }
  // 过期或 shell 已卸载时不写回，避免旧结果覆盖当前状态栏与 theme-color
  if (isStale() || !shell.isConnected) return;
  const resolvedColor = color || { r: 248, g: 247, b: 242 };
  const tone = colorBrightness(resolvedColor) < 128 ? "dark" : "light";

  shell.style.setProperty(
    "--status-bar-color",
    tone === "dark" ? "rgba(255,255,255,0.9)" : "#1a1a1a"
  );

  // Drive the browser/PWA status-bar background to follow the actual page color.
  // Chrome/Edge use this meta tag for the Android status bar in standalone/minimal-ui.
  if (typeof document !== "undefined") {
    let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    meta.content = toHex(resolvedColor);
  }
}
