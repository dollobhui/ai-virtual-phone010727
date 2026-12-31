import { loadListenHistory } from "./listen-together";
import { loadChatSessions, loadChatMessages } from "./chat-storage";
import { loadCapsules } from "./time-capsule";
import { loadWishes } from "./wishlist";

const day = (t: number | string) => new Date(t).toLocaleDateString("zh-CN");
const STOP = new Set("这个 那个 就是 什么 怎么 一个 我们 你们 他们 自己 可以 没有 知道 觉得 现在 还是 但是 因为 所以 如果 然后 时候 一下 这样 那样 不是 已经 真的".split(" "));

// Reuse the sorted message references while switching years. Never copy media data.
export function reportHistory(characterId: string) {
  return loadChatSessions().filter(s => !s.isGroup && s.contactId === characterId)
    .flatMap(s => loadChatMessages(s.id));
}

function top(counts: Map<string, number>, limit: number) {
  const result: [string, number][] = [];
  counts.forEach((n, key) => {
    if (result.length === limit && n <= result[limit - 1][1]) return;
    result.push([key, n]);
    result.sort((a, b) => b[1] - a[1]);
    if (result.length > limit) result.pop();
  });
  return result;
}

export async function buildReport(characterId: string, year: number, history = reportHistory(characterId), signal?: AbortSignal) {
  const current = new Date().getFullYear();
  const years = new Set([current]);
  function include(t: number | string) {
    const y = new Date(t).getFullYear();
    if (y > 0 && y <= current) years.add(y);
    return y === year;
  }
  const months = Array<number>(12).fill(0);
  const days = new Map<string, number>();
  const words = new Map<string, number>();
  const plays = new Map<string, number>();
  const together = loadListenHistory().filter(e => e?.characterId === characterId && include(e.at));
  for (const e of together) {
    if (typeof e.title === "string") plays.set(e.title, (plays.get(e.title) ?? 0) + 1);
  }

  let total = 0, first = Infinity;
  const seg = Intl.Segmenter && new Intl.Segmenter("zh-CN", { granularity: "word" });
  let deadline = performance.now() + 8;
  for (let i = 0; i < history.length; i++) {
    if (performance.now() >= deadline) {
      // Let Safari paint and handle back/year changes between batches.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (signal?.aborted) throw new Error("已取消");
      deadline = performance.now() + 8;
    }
    const m = history[i];
    if (!m || m.isRetracted || !include(m.createdAt)) continue;
    const content = typeof m.content === "string" ? m.content : "";
    if (m.role === "user" || m.role === "assistant") {
      const date = new Date(m.createdAt);
      total++;
      first = Math.min(first, date.getTime());
      months[date.getMonth()]++;
      const key = year + "/" + (date.getMonth() + 1) + "/" + date.getDate();
      days.set(key, (days.get(key) ?? 0) + 1);
      // Old imports may contain inline media. Never feed a whole data URL or
      // unbounded text to the native word segmenter.
      const text = content.slice(0, 4096).replace(/https?:\S+|data:\S+|\[[^\]]{0,256}\]|<[^>]{0,256}>/g, " ");
      for (const { segment, isWordLike } of seg?.segment(text) ?? []) {
        if (isWordLike && segment.length > 1 && segment.length <= 48 && !STOP.has(segment)) {
          words.set(segment, (words.get(segment) ?? 0) + 1);
        }
      }
    }

    let title: string | undefined;
    if (m.mediaType === "music_notify") {
      const next = history[i + 1];
      if (next?.mediaType === "music_not_found" || next?.content === "没有找到这个音乐哦~") continue;
      title = content.slice(0, 1024).match(/播放了「(.+)」/)?.[1];
    } else if (m.mediaType === "music_share" || m.mediaType === "music") {
      title = m.mediaData?.musicTitle;
    }
    if (typeof title !== "string" || !title || m.mediaData?.musicTogether) continue;
    if (!together.some(e => e.title === title && Math.abs(e.at - Date.parse(m.createdAt)) < 60000)) {
      plays.set(title, (plays.get(title) ?? 0) + 1);
    }
  }
  const busiest = top(days, 1)[0];
  const moments = [
    ...(Number.isFinite(first) ? [`${day(first)} 这一年的第一次聊天`] : []),
    ...(busiest ? [`${busiest[0]} 聊得最多的一天（${busiest[1]} 条）`] : []),
    ...loadWishes().filter(w => w.characterId === characterId && !w.removed && w.doneAt && include(w.doneAt))
      .map(w => `${day(w.doneAt!)} 完成约定：${w.text}`),
    ...loadCapsules().filter(c => c.characterId === characterId && include(c.createdAt))
      .map(c => `${day(c.createdAt)} 埋下时间胶囊`),
  ];
  return { characterId, year, months, years: [...years].sort((a, b) => b - a), days: days.size, total, words: top(words, 8), songCount: plays.size, songs: top(plays, 5), moments: moments.slice(0, 10) };
}
