"use client";

import { useEffect } from "react";
import { hydrateChatStorage } from "@/lib/chat-storage";
import { useMusicControls } from "@/lib/music-context";
import { trackChanged, useListeners, recordListen, setListeners, listenSeconds } from "@/lib/listen-together";
import { deliverDailySongs } from "@/lib/daily-song";
import { kvSet } from "@/lib/kv-db";

// 多个聊天窗口可以同时挂载，只有播放器负责累计时长。
export function ListenHost() {
    const { currentTrack, isPlaying } = useMusicControls();
    const listeners = useListeners();
    useEffect(() => trackChanged(currentTrack?.id), [currentTrack?.id]);
    useEffect(() => {
        if (!listeners.length) return;
        if (!currentTrack) { setListeners([]); return; }
        if (!isPlaying) return;
        for (const id of listeners) recordListen(id, currentTrack.title, currentTrack.artist);
        let start = Date.now();
        const flush = () => {
            const elapsed = Math.floor((Date.now() - start) / 1000);
            if (elapsed <= 0) return;
            start += elapsed * 1000;
            for (const id of listeners) kvSet("listen-seconds:" + id, String(listenSeconds(id) + elapsed));
        };
        const timer = window.setInterval(flush, 5000);
        window.addEventListener("pagehide", flush);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("pagehide", flush);
            flush();
        };
    }, [listeners, currentTrack, isPlaying]);

    useEffect(() => {
        let active = true;
        const check = async () => {
            if (document.hidden) return;
            await hydrateChatStorage();
            if (active) await deliverDailySongs();
        };
        void check();
        const timer = window.setInterval(check, 60000);
        document.addEventListener("visibilitychange", check);
        return () => {
            active = false;
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", check);
        };
    }, []);
    return null;
}
