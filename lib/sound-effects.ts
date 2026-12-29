// Adapted from weiguzhi1112/float @ 0248b09 (AGPL-3.0-only), 2026-12-29.
// 消息提示音、来电铃声和后台保活音频。设置与音频本体分开存，避免每次读开关都解析大字符串
import { kvGet, kvRemove, kvSet, kvSetAsync } from "./kv-db";

export type SoundKind = "send" | "receive" | "ringtone" | "keepalive";
export const SOUND_CHANGED_EVENT = "sound-settings-changed";
export const SOUND_MAX_MB: Record<SoundKind, number> = { send: 1, receive: 1, ringtone: 3, keepalive: 8 };

export type SoundConfig = { on: boolean; volume: number; name?: string };
const CONFIG_KEY = "sound_settings_v1";
const dataKey = (kind: SoundKind) => `sound_data_${kind}_v1`;
const DEFAULTS: Record<SoundKind, SoundConfig> = {
    send: { on: true, volume: 0.6 },
    receive: { on: true, volume: 0.8 },
    ringtone: { on: true, volume: 0.8 },
    keepalive: { on: true, volume: 0.5 },
};

function readAll(): Partial<Record<SoundKind, Partial<SoundConfig>>> {
    try { return JSON.parse(kvGet(CONFIG_KEY) || "{}") ?? {}; } catch { return {}; }
}
export const loadSoundConfig = (kind: SoundKind): SoundConfig => ({ ...DEFAULTS[kind], ...readAll()[kind] });
export function saveSoundConfig(kind: SoundKind, change: Partial<SoundConfig>) {
    kvSet(CONFIG_KEY, JSON.stringify({ ...readAll(), [kind]: { ...loadSoundConfig(kind), ...change } }));
    window.dispatchEvent(new CustomEvent(SOUND_CHANGED_EVENT, { detail: { kind, fileChanged: "name" in change } }));
}

export function loadSoundBlob(kind: SoundKind): Blob | null {
    const url = kvGet(dataKey(kind));
    if (!url || !url.startsWith("data:")) return null;
    try {
        const [head, body] = url.split(",");
        const raw = atob(body);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        return new Blob([bytes], { type: head.slice(5).split(";")[0] });
    } catch { return null; }
}

let context: AudioContext | null = null;
const decoded = new Map<SoundKind, AudioBuffer>();

function audioContext(): AudioContext | null {
    if (typeof window === "undefined" || !window.AudioContext) return null;
    try { context ??= new AudioContext(); } catch { return null; }
    return context;
}

/** 浏览器要求在用户手势里启用音频；切后台回来可能又被挂起，所以监听一直保留 */
export function installSoundUnlock(): () => void {
    const unlock = () => {
        const ctx = audioContext();
        if (ctx && ctx.state !== "running") void ctx.resume().catch(() => {});
    };
    const gestures = ["pointerdown", "touchend", "click", "keydown"];
    gestures.forEach(event => document.addEventListener(event, unlock, true));
    return () => gestures.forEach(event => document.removeEventListener(event, unlock, true));
}

export async function saveSoundFile(kind: SoundKind, file: File): Promise<void> {
    if (file.size > SOUND_MAX_MB[kind] * 1024 * 1024) throw new Error(`文件太大，请控制在 ${SOUND_MAX_MB[kind]}MB 以内`);
    const ctx = audioContext();
    if (!ctx) throw new Error("当前浏览器不支持播放音频");
    // 先试解码，放不出来的格式不保存
    try { await ctx.decodeAudioData(await file.arrayBuffer()); } catch { throw new Error("这个文件无法播放，请换 mp3、wav 或 m4a"); }
    const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error("读取文件失败"));
        reader.readAsDataURL(file);
    });
    const key = dataKey(kind);
    const previous = kvGet(key);
    try { await kvSetAsync(key, url); }
    catch {
        if (previous === null) kvRemove(key); else kvSet(key, previous);
        throw new Error("音频保存失败，请检查可用存储空间");
    }
    decoded.delete(kind);
    saveSoundConfig(kind, { name: file.name, on: true });
}

export function resetSoundFile(kind: SoundKind) {
    decoded.delete(kind);
    kvRemove(dataKey(kind));
    saveSoundConfig(kind, { name: undefined });
}

// 默认提示音现场合成，不用打包音频文件
function beep(ctx: AudioContext, notes: number[], volume: number) {
    notes.forEach((freq, i) => {
        const osc = ctx.createOscillator(), gain = ctx.createGain(), at = ctx.currentTime + i * 0.09;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume * 0.35), at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + 0.18);
    });
}

async function play(kind: SoundKind, loop: boolean, preview?: AbortSignal): Promise<AudioBufferSourceNode | null> {
    const { volume } = loadSoundConfig(kind);
    if (volume <= 0) return null;
    const ctx = audioContext();
    if (!ctx) return null;
    if (ctx.state !== "running") await Promise.race([ctx.resume(), new Promise(done => setTimeout(done, 300))]);
    if (ctx.state !== "running") return null; // 还没解锁就放弃，避免之后一股脑补放
    let buffer = decoded.get(kind);
    const original = buffer ? null : kvGet(dataKey(kind));
    const blob = original ? loadSoundBlob(kind) : null;
    if (blob) {
        buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
        if (original !== kvGet(dataKey(kind))) return null;
        if (kind !== "keepalive") decoded.set(kind, buffer);
    }
    if (preview?.aborted || (!preview && !loadSoundConfig(kind).on)) return null;
    if (!buffer) {
        if (kind === "send") beep(ctx, [880], volume);
        if (kind === "receive") beep(ctx, [988, 1319], volume);
        return null;
    }
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = loop;
    gain.gain.value = volume;
    source.connect(gain).connect(ctx.destination);
    source.start();
    return source;
}

const lastPlayed: Partial<Record<SoundKind, number>> = {};
export function playSound(kind: "send" | "receive") {
    if (!loadSoundConfig(kind).on || Date.now() - (lastPlayed[kind] ?? 0) < 350) return;
    lastPlayed[kind] = Date.now();
    void play(kind, false).catch(e => console.warn("[sound] 播放失败", e));
}

// Use the same gain and decoder for previews and real alerts, including on iOS.
export async function previewSound(kind: SoundKind, signal: AbortSignal) {
    const source = await play(kind, false, signal);
    if (!source) return;
    if (signal.aborted) { source.stop(); return; }
    await new Promise<void>(resolve => {
        const stop = () => source.stop();
        signal.addEventListener("abort", stop, { once: true });
        source.onended = () => {
            signal.removeEventListener("abort", stop);
            resolve();
        };
    });
}

let ringCount = 0;
let ring: AudioBufferSourceNode | null = null;
/** 来电铃声：只有上传了铃声才响。返回停止函数；多处同时调用只响一份 */
export function startRingtone(): () => void {
    if (!loadSoundConfig("ringtone").on || !kvGet(dataKey("ringtone"))) return () => {};
    if (ringCount++ === 0) {
        void play("ringtone", true).then(source => {
            if (!ringCount || ring) source?.stop();
            else ring = source;
        }).catch(e => console.warn("[sound] 铃声播放失败", e));
    }
    let stopped = false;
    return () => {
        if (stopped) return;
        stopped = true;
        if (--ringCount === 0) { ring?.stop(); ring = null; }
    };
}
