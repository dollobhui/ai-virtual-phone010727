import { loadListenHistory } from "./listen-together";
import { loadChatSessions, loadChatMessages } from "./chat-storage";
import { loadCapsules } from "./time-capsule";
import { loadWishes } from "./wishlist";

const day = (t: number | string) => new Date(t).toLocaleDateString("zh-CN");
const STOP = new Set("这个 那个 就是 什么 怎么 一个 我们 你们 他们 自己 可以 没有 知道 觉得 现在 还是 但是 因为 所以 如果 然后 时候 一下 这样 那样 不是 已经 真的".split(" "));

export function buildReport(characterId: string, year: number) {

  const current = new Date().getFullYear();
  const years = new Set([current]);
  function include(t: number | string) {
    const y = new Date(t).getFullYear();
    if (y > 0 && y <= current) years.add(y);
    return y === year;
  }
  const months = Array<number>(12).fill(0);
  const history = loadChatSessions().filter(s => !s.isGroup && s.contactId === characterId)
    .flatMap(s => loadChatMessages(s.id))
    .filter(m => !m.isRetracted && include(m.createdAt));
  const msgs = history.filter(m => m.role === "user" || m.role === "assistant");
  const days = new Map<string, number>();
  const words = new Map<string, number>();
  const seg = Intl.Segmenter && new Intl.Segmenter("zh-CN", { granularity: "word" });
  for (const m of msgs) {
    months[new Date(m.createdAt).getMonth()]++;
    days.set(day(m.createdAt), (days.get(day(m.createdAt)) ?? 0) + 1);
    // 去掉 [标签]、<标签> 和链接，避免它们进词频
    const text = m.content.replace(/\[[^\]]*\]|<[^>]*>|https?:\S+|data:\S+/g, " ");
    for (const { segment, isWordLike } of seg?.segment(text) ?? []) {
      if (isWordLike && segment.length > 1 && !STOP.has(segment)) words.set(segment, (words.get(segment) ?? 0) + 1);
    }
  }
  const plays = new Map<string, number>();
  const together = loadListenHistory().filter(e => e.characterId === characterId && include(e.at));
  for (const e of together) plays.set(e.title, (plays.get(e.title) ?? 0) + 1);
  history.forEach((m, i) => {
    const next = history[i + 1];
    let title: string | undefined;
    if (m.mediaType === "music_notify") {
      if (next?.mediaType === "music_not_found" || next?.content === "没有找到这个音乐哦~") return;
      title = m.content.match(/播放了「(.+)」/)?.[1];
    } else if (m.mediaType === "music_share" || m.mediaType === "music") {
      title = m.mediaData?.musicTitle;
    }
    // 邀请卡和点歌通知可能对应同一次实际播放。
    if (m.mediaData?.musicTogether || (title && together.some(e => e.title === title && Math.abs(e.at - Date.parse(m.createdAt)) < 60000))) return;
    if (title) plays.set(title, (plays.get(title) ?? 0) + 1);
  });
  const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
  const busiest = top(days, 1)[0];
  const first = msgs.map(m => +new Date(m.createdAt)).sort((a, b) => a - b)[0];
  const moments = [
    ...(first ? [`${day(first)} 这一年的第一次聊天`] : []),
    ...(busiest ? [`${busiest[0]} 聊得最多的一天（${busiest[1]} 条）`] : []),
    ...loadWishes().filter(w => w.characterId === characterId && !w.removed && w.doneAt && include(w.doneAt))
      .map(w => `${day(w.doneAt!)} 完成约定：${w.text}`),
    ...loadCapsules().filter(c => c.characterId === characterId && include(c.createdAt))
      .map(c => `${day(c.createdAt)} 埋下时间胶囊`),
  ];
  return { months, years: [...years].sort((a, b) => b - a), days: days.size, total: msgs.length, words: top(words, 8), songCount: plays.size, songs: top(plays, 5), moments: moments.slice(0, 10) };
}
