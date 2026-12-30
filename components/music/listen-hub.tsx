"use client";
import { cancelSleepTimer, getSleepTimer } from "@/lib/sleep-timer";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { loadCharacters } from "@/lib/character-storage";
import { useMusicControls } from "@/lib/music-context";
import { loadFirstListens, loadListenHistory, getListeners, setListeners, listenSeconds, useListeners } from "@/lib/listen-together";
import { deliverDailySongs, loadDailySong, setDailySong } from "@/lib/daily-song";
import { askCharacter } from "@/lib/character-voice";
import type { Character } from "@/lib/character-types";
import { SleepButtons } from "./sleep-buttons";

const TABS = ["回忆", "每日推歌", "睡前", "一群人听"] as const;
const card: React.CSSProperties = { background: "#fff", borderRadius: 14, padding: 14, marginTop: 12 };
const pill = (active: boolean): React.CSSProperties => ({ padding: "6px 12px", borderRadius: 99, background: active ? "#c2566b" : "#fff", color: active ? "#fff" : "#444" });

function duration(seconds: number) {
    if (seconds < 60) return `${seconds} 秒`;
    const minutes = Math.floor(seconds / 60);
    return minutes < 60 ? `${minutes} 分钟` : `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分钟`;
}

function Memories({ characters }: { characters: Character[] }) {
    const history = loadListenHistory();
    const firsts = loadFirstListens();
    const rows = characters.map(c => {
        const counts = new Map<string, number>();
        for (const e of history) {
            if (e.characterId !== c.id) continue;
            const song = `《${e.title}》- ${e.artist}`;
            counts.set(song, (counts.get(song) ?? 0) + 1);
        }
        const seconds = listenSeconds(c.id);
        return { c, seconds, first: firsts[c.id], top: [...counts].sort((a, b) => b[1] - a[1])[0] };
    }).filter(r => r.first || r.seconds).sort((a, b) => b.seconds - a.seconds);

    if (!rows.length) return <p style={card}>还没有一起听的记录。在私聊里打开「一起听」放首歌吧。</p>;
    return <>{rows.map(({ c, seconds, first, top }) => (
        <div key={c.id} style={card}>
            <strong>{c.name}</strong>
            <div>累计一起听：{duration(seconds)}</div>
            <div>听得最多：{top ? `${top[0]}（${top[1]} 次）` : "暂无"}</div>
            <div>第一次一起听：{first ? `《${first.title}》- ${first.artist}，${new Date(first.at).toLocaleDateString("zh-CN")}` : "暂无"}</div>
        </div>
    ))}</>;
}

function Daily({ characters }: { characters: Character[] }) {
    const [state, setState] = useState(loadDailySong);
    return <div style={card}>
        <p style={{ opacity: .6 }}>开启后，TA 每天在私聊发一首歌。应用打开时用近期单聊调用聊天 API，每人每天推一首。</p>
        {characters.map(c => (
            <label key={c.id} style={{ display: "flex", justifyContent: "space-between", padding: "10px 0" }}>
                <span>{c.name}</span>
                <input type="checkbox" checked={state[c.id]?.on ?? false}
                    onChange={e => { setDailySong(c.id, e.target.checked); setState(loadDailySong()); if (e.target.checked) void deliverDailySongs(); }} />
            </label>
        ))}
    </div>;
}

type Line = { name: string; text: string };
/** 关掉面板再打开，同一首歌的对话还在 */
let saved: { song: string; ids: string[]; lines: Line[] } = { song: "", ids: [], lines: [] };

function Group({ characters }: { characters: Character[] }) {
    const music = useMusicControls();
    const track = music?.currentTrack;
    const song = track ? `《${track.title}》- ${track.artist}` : "";
    const [ids, setIds] = useState(() => saved.ids.filter(id => characters.some(c => c.id === id)));
    const [lines, setLines] = useState(saved.song === song && ids.length === saved.ids.length ? saved.lines : []);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const linesRef = useRef(lines);
    const songRef = useRef(song);
    const alive = useRef(true);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

    const update = (next: Line[]) => {
        linesRef.current = next;
        setLines(next);
        saved = { song: songRef.current, ids, lines: next };
    };
    // 换歌后开一段新对话
    useEffect(() => {
        if (songRef.current === song) return;
        songRef.current = song;
        update([]);
        if (getListeners() === ids) setListeners([]);
    }, [song]);

    // 群听只在面板内生效。成员变动后不会把上一组对话发给新来的角色。
    useEffect(() => () => {
        if (getListeners() === ids) setListeners([]);
    }, [ids]);

    async function round() {
        const present = characters.filter(c => ids.includes(c.id));
        const about = songRef.current;
        if (!track || !music.isPlaying || present.length < 2) return;
        setListeners(ids);
        setError("");
        try {
            for (const c of present) {
                setBusy(c.name);
                const text = await askCharacter(c,
                    `你和对方、${present.filter(o => o.id !== c.id).map(o => o.name).join("、")}正在一起听同一首歌。用你自己的口吻说一两句：可以聊这首歌，也可以接别人的话。不要替别人说话，只输出你说的内容。`,
                    `歌曲：${about}。不要引用歌词。\n目前的对话：\n${linesRef.current.slice(-24).map(l => `${l.name}：${l.text}`).join("\n") || "（还没人开口）"}`);
                if (!alive.current || songRef.current !== about || getListeners() !== ids) return;
                update([...linesRef.current, { name: c.name, text }]);
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : "生成失败");
        } finally {
            setBusy("");
        }
    }

    return <div style={card}>
        <div>{song || "先在音乐 app 放一首歌"}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "10px 0" }}>
            {characters.map(c => (
                <button key={c.id} type="button" aria-pressed={ids.includes(c.id)} disabled={Boolean(busy)} style={{ ...pill(ids.includes(c.id)), border: "1px solid #ddd" }}
                    onClick={() => { const next = ids.includes(c.id) ? ids.filter(i => i !== c.id) : [...ids, c.id]; setIds(next); update([]); saved.ids = next; }}>{c.name}</button>
            ))}
        </div>
        <p style={{ opacity: .65 }}>{getListeners().length === 1 && "开始群听会结束双人一起听。"}{music.isPlaying ? "每轮按所选角色各调用一次聊天 API，离开本页结束群听。" : "请先播放一首歌。"}切换成员会清空本轮对话。</p>
        {lines.map((l, i) => <p key={i} style={{ marginTop: 8 }}><strong>{l.name}</strong>：{l.text}</p>)}
        {busy && <p style={{ opacity: .5 }}>{busy}正在说…</p>}
        {error && <p style={{ color: "#c00" }}>{error}</p>}
        <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="你也说一句（可不填）"
            style={{ width: "100%", marginTop: 12, padding: 10, borderRadius: 10, border: "1px solid #ddd" }} />
        <button type="button" disabled={!track || !music.isPlaying || ids.length < 2 || Boolean(busy)}
            style={{ ...pill(true), marginTop: 10, opacity: !track || !music.isPlaying || ids.length < 2 || busy ? .4 : 1 }}
            onClick={() => { if (draft.trim()) { update([...linesRef.current, { name: "对方", text: draft.trim() }]); setDraft(""); } void round(); }}>
            {ids.length < 2 ? "至少选两个角色" : lines.length ? "让他们接话" : "开始听"}
        </button>
    </div>;
}

export function ListenHub({ onClose }: { onClose: () => void }) {
    const [tab, setTab] = useState<(typeof TABS)[number]>("回忆");
    const characters = loadCharacters();
    const listeners = useListeners();
    const partner = listeners.length === 1 ? characters.find(c => c.id === listeners[0]) : undefined;
    const [sleepId, setSleepId] = useState(partner?.id ?? characters[0]?.id ?? "");
    return createPortal(
        <div role="dialog" aria-modal="true" aria-label="一起听" style={{ position: "fixed", inset: 0, zIndex: 9000, overflowY: "auto", background: "#f4f1ee", color: "#333", fontSize: 14, padding: "calc(env(safe-area-inset-top, 0px) + 16px) 16px calc(env(safe-area-inset-bottom, 0px) + 24px)" }}>
            <button type="button" onClick={onClose}>‹ 返回</button>
            <h1 style={{ margin: "16px 0", fontSize: 24, fontWeight: 600 }}>一起听</h1>
            {partner && <div style={{ ...card, display: "flex", justifyContent: "space-between" }}>
                <span>和{partner.name}一起听</span>
                <button type="button" onClick={() => {
                    if (getSleepTimer()?.characterId === partner.id) cancelSleepTimer();
                    setListeners([]);
                }}>结束一起听</button>
            </div>}
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                {TABS.map(t => <button key={t} type="button" style={pill(t === tab)} onClick={() => setTab(t)}>{t}</button>)}
            </div>
            {!characters.length ? <p style={card}>还没有角色。</p>
                : tab === "回忆" ? <Memories characters={characters} />
                : tab === "每日推歌" ? <Daily characters={characters} />
                : tab === "睡前" ? <div style={card}>
                    <p style={{ opacity: .6 }}>先放好歌，选谁陪你睡。到点停播，提前 45 秒使用近期私聊调用聊天 API 生成晚安。保持应用打开。</p>
                    <select aria-label="睡前陪伴角色" value={sleepId} onChange={e => setSleepId(e.target.value)} style={{ padding: 8, margin: "10px 0" }}>
                        {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <SleepButtons characterId={sleepId} />
                </div>
                : <Group characters={characters} />}
        </div>,
        document.body,
    );
}
