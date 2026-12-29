// Adapted from weiguzhi1112/float @ 0248b09 (AGPL-3.0-only), 2026-12-29.
"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Play, Square } from "lucide-react";
import { loadSoundConfig, previewSound, resetSoundFile, saveSoundConfig, saveSoundFile, SOUND_CHANGED_EVENT, SOUND_MAX_MB, type SoundKind } from "@/lib/sound-effects";
import "./sound-setting.css";

type Row = { kind: SoundKind; label: string; fallback: string };
const GROUPS: { title: string; rows: Row[] }[] = [
    { title: "聊天", rows: [
        { kind: "send", label: "发送消息", fallback: "默认" },
        { kind: "receive", label: "收到消息", fallback: "默认" },
    ] },
    { title: "来电与后台", rows: [
        { kind: "ringtone", label: "来电铃声", fallback: "未设置，沿用振动设置" },
        { kind: "keepalive", label: "后台保活", fallback: "默认静音，需开启后台保活" },
    ] },
];
const synthesized = (kind: SoundKind) => kind === "send" || kind === "receive";

export function SoundSetting({ onNotice }: { onNotice: (text: string) => void }) {
    const [, setTick] = useState(0);
    const [saving, setSaving] = useState(false);
    const preview = useRef<AbortController | null>(null);
    const [playing, setPlaying] = useState<SoundKind | null>(null);

    const stopPreview = () => {
        preview.current?.abort();
        preview.current = null;
        setPlaying(null);
    };
    useEffect(() => {
        const refresh = () => setTick(n => n + 1);
        window.addEventListener(SOUND_CHANGED_EVENT, refresh);
        return () => {
            window.removeEventListener(SOUND_CHANGED_EVENT, refresh);
            preview.current?.abort();
        };
    }, []);

    const listen = async (kind: SoundKind) => {
        stopPreview();
        if (playing === kind) return;
        const controller = new AbortController();
        preview.current = controller;
        setPlaying(kind);
        try { await previewSound(kind, controller.signal); }
        catch { if (!controller.signal.aborted) onNotice("播放失败"); }
        finally { if (!controller.signal.aborted) stopPreview(); }
    };
    const pick = async (kind: SoundKind, input: HTMLInputElement) => {
        const file = input.files?.[0];
        input.value = "";
        if (!file) return;
        stopPreview();
        setSaving(true);
        try { await saveSoundFile(kind, file); onNotice("已更换"); }
        catch (e) { onNotice(e instanceof Error ? e.message : "更换失败"); }
        finally { setSaving(false); }
    };

    return (
        <div className="snd">
            {GROUPS.map(group => (
                <section key={group.title}>
                    <h3>{group.title}</h3>
                    <ul>
                        {group.rows.map(({ kind, label, fallback }) => {
                            const config = loadSoundConfig(kind);
                            const custom = Boolean(config.name);
                            const off = kind !== "keepalive" && !config.on;
                            const percent = Math.round(config.volume * 100);
                            return (
                                <li key={kind} className={off ? "off" : undefined}>
                                    <button type="button" className="snd-play" disabled={!custom && !synthesized(kind)}
                                        aria-label={playing === kind ? `停止试听${label}` : `试听${label}`} onClick={() => listen(kind)}>
                                        {playing === kind ? <Square size={12} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                                    </button>
                                    <div className="snd-name">
                                        <b>{label}</b>
                                        <small>{config.name || fallback}</small>
                                    </div>
                                    {kind !== "keepalive" ? <button type="button" className="ui-toggle" role="switch" aria-label={label}
                                        aria-checked={config.on} data-checked={config.on ? "" : undefined}
                                        onClick={() => saveSoundConfig(kind, { on: !config.on })}>
                                        <span className="ui-toggle-knob" />
                                    </button> : <span />}
                                    <div className="snd-controls">
                                        <input type="range" min={0} max={100} value={percent} aria-label={`${label}音量`} style={{ "--fill": `${percent}%` } as CSSProperties}
                                            onChange={e => { if (playing === kind) stopPreview(); saveSoundConfig(kind, { volume: Number(e.target.value) / 100 }); }} />
                                        <label className="snd-link">
                                            换声音
                                            <input type="file" disabled={saving} className="snd-file" aria-label={`上传${label}音频，最大 ${SOUND_MAX_MB[kind]}MB`} accept="audio/*,.mp3,.wav,.m4a" onChange={e => void pick(kind, e.target)} />
                                        </label>
                                        {custom && <button type="button" className="snd-link" disabled={saving} onClick={() => { stopPreview(); resetSoundFile(kind); }}>还原</button>}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
            <p>可换成 mp3、wav、m4a。聊天音效限 1MB，铃声 3MB，保活音频 8MB。后台保活在「设置」中开启。iPhone 的保活音量可能跟随系统媒体音量。</p>
            <p>改编自 <a className="underline" href="https://github.com/weiguzhi1112/float/tree/0248b0914137211c1057278ff344ab77050352c1" target="_blank" rel="noopener noreferrer">weiguzhi1112/float</a> · <a className="underline" href="https://github.com/dollobhui/ai-virtual-phone010727/tree/dollob-sounds" target="_blank" rel="noopener noreferrer">本版源码</a></p>
        </div>
    );
}
