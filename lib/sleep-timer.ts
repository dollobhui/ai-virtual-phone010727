// 睡前一起听：计时放在模块里，离开聊天或音乐页也照常停播
import { loadCharacters } from "./character-storage";
import { createOrGetSession, pushChatMessage } from "./chat-storage";
import { askCharacter, recentChat, refreshChat } from "./character-voice";
import { getMusicControlBridge } from "./music-control-bridge";

export type SleepState = { characterId: string; minutes: number; endsAt: number } | null;

let state: SleepState = null;
let timer: number | undefined;
let version = 0;
const listeners = new Set<() => void>();
const set = (next: SleepState) => { state = next; listeners.forEach(fn => fn()); };

export const getSleepTimer = () => state;
export const subscribeSleepTimer = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function cancelSleepTimer() {
    version++;
    window.clearInterval(timer);
    set(null);
}

async function sayGoodnight(characterId: string, started: number) {
    const character = loadCharacters().find(c => c.id === characterId);
    if (!character) return;
    let text = "晚安。";
    try {
        const track = getMusicControlBridge()?.getState().currentTrack;
        text = await askCharacter(character,
            "对方听着歌快睡着了，音乐马上要停。用你的口吻发一句简短的晚安，只输出这一句话。",
            `正在听：${track ? `《${track.title}》- ${track.artist}` : "一首歌"}\n最近的聊天：\n${recentChat(characterId)}`);
    } catch (error) {
        console.warn("[SleepTimer]", error);
    }
    if (started !== version || !loadCharacters().some(c => c.id === characterId)) return;
    const sessionId = createOrGetSession(characterId).id;
    pushChatMessage({ sessionId, role: "assistant", content: text });
    refreshChat(sessionId);
}

export function startSleepTimer(characterId: string, minutes: number) {
    cancelSleepTimer();
    let said = false;
    const endsAt = Date.now() + minutes * 60_000;
    set({ characterId, minutes, endsAt });
    timer = window.setInterval(() => {
        const left = endsAt - Date.now();
        // 提前 45 秒生成晚安，赶在停播前送到
        if (left <= 45_000 && !said) { said = true; void sayGoodnight(characterId, version); }
        if (left <= 0) { getMusicControlBridge()?.pause(); window.clearInterval(timer); set(null); }
    }, 1000);
}
