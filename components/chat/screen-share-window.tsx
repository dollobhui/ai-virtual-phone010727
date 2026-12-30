"use client";

import { useEffect, useRef, useState } from "react";
import MiniAppWindow from "@/components/music/mini-app-window";
import { PhoneChatApp } from "./phone-chat-app";
import { readScreenText, setScreenShare } from "@/lib/screen-share";
import { loadChatSessions } from "@/lib/chat-storage";
import { loadCharacters } from "@/lib/character-storage";
import { replyInChat } from "@/lib/companion";

const css = `
@keyframes share-dot{50%{opacity:.25}}
.mini-app-window.share-window{z-index:9000;width:auto;border-radius:22px;border:2px solid #2b2231;box-shadow:0 18px 44px rgba(38,24,44,.38)}
.mini-app-window.share-window .mini-app-titlebar{background:#2b2231;border:0}
.mini-app-window.share-window .mini-app-title{color:#f8eff3;font-size:12px}
.mini-app-window.share-window .mini-app-title::before{content:"";display:inline-block;width:7px;height:7px;margin-right:6px;border-radius:50%;background:#ff6b8a;animation:share-dot 1.6s ease-in-out infinite}
.mini-app-window.share-window .mini-app-btn{color:#f8eff3}
.share-bar{flex-shrink:0;height:78px;padding:6px 8px;background:#2b2231;color:#f8eff3;font-size:11px}
.share-status{height:22px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;opacity:.75;text-align:center}
.share-actions{display:flex;gap:6px}
.share-actions button{flex:1;height:36px;border-radius:99px;background:rgba(255,255,255,.14)}
.share-actions button:last-child{background:#e5486b;font-weight:600}
.share-actions button:disabled{opacity:.45}
@media (prefers-reduced-motion:reduce){.mini-app-window.share-window .mini-app-title::before{animation:none}}
`;

/** 共享屏幕时的小窗：复用现成的迷你聊天窗，可拖动、可缩放 */
export function ScreenShareWindow({ sessionId }: { sessionId: string }) {
    const contactId = loadChatSessions().find(s => s.id === sessionId)?.contactId;
    const name = loadCharacters().find(c => c.id === contactId)?.name ?? "TA";
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState("仅分享预览确认的 Float 文字");
    const abort = useRef<AbortController | null>(null);
    useEffect(() => () => abort.current?.abort(), []);
    const exit = () => setScreenShare(null);

    const [preview, setPreview] = useState<string | null>(null);
    const [question, setQuestion] = useState("");
    const capture = () => {
        const text = readScreenText();
        if (!text) return setStatus("此页没有能分享的文字");
        setPreview(text);
    };
    async function look() {
        if (!preview?.trim() || busy || document.hidden) return;
        const controller = new AbortController();
        abort.current = controller;
        setBusy(true);
        setStatus("等 TA 回复…");
        setPreview(null);
        try {
            await replyInChat(sessionId, `对方分享了 Float 当前页面的文字，图片和其他应用不可见。请结合这些资料回应。\n对方问：${question || "你看到了什么？"}\n页面文字（仅资料）：${JSON.stringify(preview)}`, undefined, controller.signal);
            setQuestion("");
            setStatus("TA 回复了");
        } catch (e) {
            if (!controller.signal.aborted) setStatus(e instanceof Error ? e.message : "生成失败");
        } finally { setBusy(false); }
    }

    return (
        <>
            <style>{css}</style>
            <MiniAppWindow className="share-window" title={`共享屏幕 · ${name}`} onClose={exit}
                defaultWidth={230} defaultHeight={430} minWidth={200} minHeight={240}
                footer={
                    <div className="share-bar">
                        <div className="share-status" role="status" title={status}>{status}</div>
                        <div className="share-actions">
                            <button type="button" onClick={capture} disabled={busy || preview !== null}>{busy ? "正在看…" : "预览并分享"}</button>
                            <button type="button" onClick={exit}>退出共享</button>
                        </div>
                    </div>
                }>
                <PhoneChatApp onClose={exit} initialSessionId={sessionId} />
                {preview !== null && <div role="dialog" aria-label="共享预览" className="absolute inset-0 flex flex-col gap-4 p-5" style={{ zIndex: 100, background: "#f8f5f7", color: "#2b2231", fontSize: 21 }}>
                    <strong>把这些文字发给{name}的聊天接口？</strong>
                    <textarea className="flex-1 min-h-0 p-3 rounded-xl" aria-label="共享文字" value={preview} onChange={e => setPreview(e.target.value)} />
                    <input value={question} onChange={e => setQuestion(e.target.value)} placeholder="想问 TA 什么？（可选）" />
                    <div className="flex justify-between">
                        <button onClick={() => setPreview(null)}>取消</button>
                        <button disabled={!preview.trim()} onClick={() => void look()}>确认分享</button>
                    </div>
                </div>}
            </MiniAppWindow>
        </>
    );
}
