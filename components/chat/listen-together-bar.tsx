"use client";
import { Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { parseTimedLyrics } from "@/lib/music-storage";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMusicControlsOptional, usePlaybackTime } from "@/lib/music-context";
import { claimSongComment, getListeners, setListeners, useListeners, listenSeconds } from "@/lib/listen-together";
import { kvGet, kvSet } from "@/lib/kv-db";
import { cancelSleepTimer, getSleepTimer } from "@/lib/sleep-timer";
import { SleepButtons } from "@/components/music/sleep-buttons";
import { ListenBall } from "./listen-ball";

function CurrentLyric({ text }: { text: string }) {
    const time = usePlaybackTime();
    const lyrics = useMemo(() => parseTimedLyrics(text), [text]);
    for (let i = lyrics.length - 1; i >= 0; i--) {
        if (lyrics[i].time <= time) return lyrics[i].text ? <div className="mt-1 truncate">{lyrics[i].text}</div> : null;
    }
    return null;
}

type Props = {
    characterId: string; name: string; avatar?: string;
    onSongChange: () => void;
};

export function ListenTogetherBar({ characterId, name, avatar, onSongChange }: Props) {
    const music = useMusicControlsOptional();
    const listeners = useListeners();
    const on = listeners.length === 1 && listeners[0] === characterId;
    const track = music?.currentTrack;
    const [closed, setClosed] = useState(false);
    const [open, setOpen] = useState(false);
    const key = "listen-comment:" + characterId;
    const [comment, setComment] = useState(() => kvGet(key) === "1");
    useEffect(() => { if (on) setClosed(false); }, [on]);
    // 角色点歌沿用 ChatRoom 中现有的音乐指令，避免重复播放。
    const callbackRef = useRef(onSongChange);
    callbackRef.current = onSongChange;
    const songRef = useRef(track?.id);
    const playing = Boolean(music?.isPlaying);
    useEffect(() => {
        if (!on || !comment) { songRef.current = track?.id; return; }
        if (!track || track.id === songRef.current || !playing) return;
        const timer = window.setTimeout(() => {
            songRef.current = track.id;
            if (!document.hidden && getListeners() === listeners && claimSongComment(track.id)) callbackRef.current();
        }, 8000);
        return () => window.clearTimeout(timer);
    }, [track?.id, playing, on, comment, listeners]);

    const shown = Boolean(track && (on || (playing && !closed && !listeners.length)));
    useEffect(() => {
        if (!shown) return;
        const style = document.createElement("style");
        style.textContent = ".music-float{display:none!important}";
        document.head.appendChild(style);
        return () => style.remove();
    }, [shown]);

    if (!music || !shown || !track) return null;
    const start = () => setListeners([characterId]);
    const close = () => {
        if (on) {
            setListeners([]);
            if (getSleepTimer()?.characterId === characterId) cancelSleepTimer();
        }
        setOpen(false);
        setClosed(true);
    };
    const round: React.CSSProperties = { width: 40, height: 40, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 14 };

    return (
        <ListenBall name={name} avatar={avatar} cover={track?.coverUrl} spinning={music.isPlaying} notice={on ? (playing ? `正在和${name}一起听` : "已暂停") : ""}
            duration={music.duration} open={open} onOpenChange={setOpen}
            mini={<div className="flex items-center gap-2">
                <div className="min-w-0 flex-1 truncate font-semibold">{track ? track.title : "还没点歌"}</div>
                {track && <button type="button" onClick={music.togglePlay} aria-label={music.isPlaying ? "暂停" : "播放"} style={{ ...round, width: 34, height: 34, background: "#f0a6b8", color: "#2b2231" }}>{music.isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}</button>}
                {track && <button type="button" onClick={music.next} aria-label="下一首" style={{ ...round, width: 34, height: 34 }}><SkipForward size={16} fill="currentColor" /></button>}
            </div>}>
            <div className="truncate text-sm font-semibold">{track ? track.title : "去音乐 app 点一首歌吧"}</div>
            <div className="truncate opacity-70">{track.artist}</div>
            {track.lyrics && <CurrentLyric text={track.lyrics} />}
            {!on ? (
                <>
                    <button type="button" onClick={start} className="mt-3 w-full rounded-full py-2 font-semibold" style={{ background: "#f0a6b8", color: "#2b2231" }}>和{name}一起听</button>
                    <button type="button" onClick={close} className="mt-2 w-full py-1 opacity-60">收起悬浮球</button>
                </>
            ) : (
                <>
                    <div className="mt-2 truncate" style={{ color: "#f0a6b8" }}>{music.isPlaying ? `正在和${name}一起听` : "已暂停"}</div>
                    <div className="my-2 flex items-center justify-center gap-4">
                        <button type="button" onClick={music.prev} aria-label="上一首" style={round}><SkipBack size={16} fill="currentColor" /></button>
                        <button type="button" onClick={music.togglePlay} aria-label={music.isPlaying ? "暂停" : "播放"} style={{ ...round, width: 48, height: 48, background: "#f0a6b8", color: "#2b2231" }}>{music.isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}</button>
                        <button type="button" onClick={music.next} aria-label="下一首" style={round}><SkipForward size={16} fill="currentColor" /></button>
                    </div>
                    {track && <SleepButtons characterId={characterId} />}
                    <div className="mt-1 flex items-center justify-between">
                        <button type="button" aria-pressed={comment} className={comment ? "" : "opacity-50"}
                            onClick={() => { kvSet(key, comment ? "0" : "1"); setComment(!comment); }}>切歌评论{comment ? "开" : "关"}</button>
                        <button type="button" onClick={close} className="opacity-60">结束一起听</button>
                    </div>
                    <div className="mt-2 opacity-50">累计一起听 {Math.floor(listenSeconds(characterId) / 60)} 分钟{comment && " · 切歌 8 秒后调用聊天 API"}</div>
                </>
            )}
        </ListenBall>
    );
}
