"use client";

import { useEffect, useState } from "react";
import { loadCharacters } from "@/lib/character-storage";
import { loadWishes, scanWishes, updateWish, type Wish } from "@/lib/wishlist";
import { setReminder } from "@/lib/promise-remind";
import { CHAT_MESSAGE_PUSHED_EVENT, hydrateChatStorage, type ChatMessage } from "@/lib/chat-storage";

const localInput = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** 时间 + “提醒我”按钮，弹窗和心愿单共用 */
export function ReminderControls({ wish, onDone }: { wish: Wish; onDone: (message: string) => void }) {
    const [value, setValue] = useState(() => localInput(wish.when!));
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const set = async () => {
        const when = new Date(value).getTime();
        if (!(when > Date.now())) { setError("请选一个将来的时间"); return; }

        setBusy(true);
        try {
            const result = await setReminder(wish.characterId, wish.text, when);
            updateWish(wish.id, { when, asked: true, wakeId: result.wakeId });
            onDone(result.offline ? `提醒已设好；关掉应用时可能收不到：${result.offline}` : "提醒已设好");
        } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
    };
    return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", margin: "8px 0" }}>
            <input type="datetime-local" aria-label="提醒时间" className="ui-input" value={value} onChange={e => setValue(e.target.value)} />
            <button type="button" disabled={busy} className="ui-btn ui-btn-action" onClick={() => void set()}>提醒我</button>
            {error && <span role="alert">{error}</span>}
        </div>
    );
}

/** 全局：聊天里认出约定后问一次要不要提醒 */
export function PromiseAsk() {
    const [wish, setWish] = useState<Wish>();
    useEffect(() => {
        let active = true;
        let timer: number;
        const refresh = () => {
            const next = loadWishes().find(w => w.when && w.when > Date.now() && !w.asked && !w.removed && !w.doneAt);
            setWish(next);
            window.clearTimeout(timer);
            if (next?.when) timer = window.setTimeout(refresh, Math.min(next.when - Date.now() + 10, 2147483647));
        };
        const check = (event?: Event) => {
            const msg = (event as CustomEvent<{ message: ChatMessage }> | undefined)?.detail?.message;
            if (msg && msg.role !== "user" && msg.role !== "assistant") return;
            scanWishes(msg);
            refresh();
        };
        void hydrateChatStorage().then(() => { if (active) check(); });
        window.addEventListener(CHAT_MESSAGE_PUSHED_EVENT, check);
        window.addEventListener("float-wishes-updated", refresh);
        return () => {
            active = false;
            window.clearTimeout(timer);
            window.removeEventListener(CHAT_MESSAGE_PUSHED_EVENT, check);
            window.removeEventListener("float-wishes-updated", refresh);
        };
    }, []);
    if (!wish) return null;
    const name = loadCharacters().find(c => c.id === wish.characterId)?.name ?? "TA";
    const refreshAfterSetting = () => setWish(current => current?.id === wish.id ? undefined : current);
    const close = () => { updateWish(wish.id, { asked: true }); };
    return (
        <div role="dialog" aria-label="约定提醒" style={{ position: "fixed", left: 12, right: 12, bottom: "calc(env(safe-area-inset-bottom, 0px) + 80px)", zIndex: 9050, maxWidth: 420, margin: "0 auto", padding: 14, borderRadius: 18, background: "#2b2231", color: "#f8eff3", fontSize: 13, boxShadow: "0 8px 24px rgba(0,0,0,.3)" }}>
            <p>和{name}的约定：{wish.text}</p>
            <ReminderControls key={wish.id} wish={wish} onDone={refreshAfterSetting} />
            <button type="button" onClick={close} style={{ opacity: .7 }}>不用提醒</button>
        </div>
    );
}
