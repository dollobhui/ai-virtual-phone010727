"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { PageShell } from "@/components/ui/page-shell";
import { createPortal } from "react-dom";
import { clearInspectLog, DEFAULT_INSPECT, inspectNow, inviteToMyPhone, loadInspect, loadInspectLog, respondToInspect, saveInspect, weeklyReport, getInspectStatus, subscribeInspectStatus, type InspectConfig } from "@/lib/phone-inspect";
import { loadCharacters } from "@/lib/character-storage";
import { loadChatSessions } from "@/lib/chat-storage";
import { inspectionTools, pendingApproval, subscribeApproval } from "@/lib/inspect-tools";
import { runDueInspections } from "@/lib/phone-inspect";
import { isChatStorageHydrated } from "@/lib/chat-storage";

const SCOPES = [["chats", "其他私聊和群聊"], ["music", "一起听记录"]] as const;

export function PhoneInspectDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
    const [config, setConfig] = useState(() => loadInspect()[sessionId] ?? DEFAULT_INSPECT);
    const [log, setLog] = useState(() => loadInspectLog().filter(l => l.sessionId === sessionId));
    const [others] = useState(() => {
        const characters = loadCharacters();
        return loadChatSessions().filter(s => s.id !== sessionId)
            .map(s => ({ id: s.id, name: s.isGroup ? `群聊「${s.groupName}」` : characters.find(c => c.id === s.contactId)?.name ?? "某人" }));
    });
    const hidden = config.hidden ?? [];
    const [tools] = useState(inspectionTools);
    const allowed = config.allowed ?? [];
    const ready = config.chats || config.music || (config.tools && tools.some(t => allowed.includes(t.key)));
    const [reply, setReply] = useState("");
    const [status, setStatus] = useState("");
    const [busy, setBusy] = useState(false);
    const act = async (run: () => Promise<void>) => {
        setBusy(true); setStatus("TA 正在回复…");
        try { await run(); setStatus("已发到私聊"); }
        catch (e) { setStatus(e instanceof Error ? e.message : "失败了"); }
        setBusy(false);
    };
    const save = () => { saveInspect(sessionId, config); onClose(); };
    const view = useSyncExternalStore(subscribeInspectStatus, () => getInspectStatus(sessionId), () => undefined);
    const viewing = view?.state === "viewing";
    const set = (patch: Partial<InspectConfig>) => setConfig({ ...config, ...patch });
    const checkNow = () => {
        saveInspect(sessionId, config);
        void inspectNow(sessionId, config).catch(e => console.warn("[PhoneInspect]", e)).finally(() => setLog(loadInspectLog().filter(l => l.sessionId === sessionId)));
    };

    // 和应用「设置」同一套行样式
    const toggle = (label: string, checked: boolean, onChange: (next: boolean) => void, disabled?: boolean) => (
        <div className="menu-item" key={label}>
            <div className="menu-label-group"><span className="menu-label">{label}</span></div>
            <button type="button" className="ui-toggle" role="switch" aria-label={label} aria-checked={checked} data-checked={checked ? "" : undefined} disabled={disabled} onClick={() => onChange(!checked)}><span className="ui-toggle-knob" /></button>
        </div>
    );
    const action = (label: string, onClick: () => void, disabled?: boolean) => (
        <button type="button" className="menu-item" style={{ opacity: disabled ? .45 : 1 }} disabled={disabled} onClick={onClick}><div className="menu-label-group"><span className="menu-label">{label}</span></div></button>
    );

    return createPortal(
        <div className="modal-overlay" data-ui="modal" style={{ display: "block", padding: 0, zIndex: 9400, background: "var(--c-bg, #fafafa)" }}>
            <PageShell title="让 TA 查我手机" onBack={onClose} rightAction={<button type="button" className="ui-link-btn" onClick={save}>保存</button>}>
                <div className="page-menu pi-menu">
                    <p className="menu-group-desc">先选可见范围。查看时会把所选 Float 记录发给 TA 的聊天接口。定时查看需要应用在前台。</p>
                    <div className="menu-group" aria-live="polite">
                        {view && <div className="menu-item">
                            <div className="menu-label-group">
                                <span className="menu-label">{viewing ? "TA 正在查看你的手机…" : view.state === "done" ? "查看完成" : "查看失败"}</span>
                                <span className="menu-desc">{view.step}　{new Date(view.at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</span>
                            </div>
                            <span className="ui-status-tag">{viewing ? "查看中" : view.state === "done" ? "已看完" : "未完成"}</span>
                        </div>}
                        {view?.seen.map(title => <div className="menu-item" key={title}>
                            <div className="menu-label-group"><span className="menu-desc">{title}</span></div>
                            <span className="menu-desc">{viewing ? "正在看" : "看过"}</span>
                        </div>)}
                        {action(viewing ? "查看中…" : "现在就查一次", checkNow, viewing || !ready || busy)}
                    </div>

                    <h3 className="settings-menu-section-title">时间</h3>
                    <div className="menu-group">
                        {toggle("每天定时查", config.on, on => set({ on }))}
                        <div className="menu-item"><div className="menu-label-group"><span className="menu-label">时间</span></div><input type="time" className="ui-input" style={{ width: "auto" }} value={config.time} onChange={e => e.target.value && set({ time: e.target.value })} /></div>
                        {toggle("随机突击（之后 1 小时内）", config.random === true, random => set({ random }))}
                        {toggle("周日附带本周小结", config.weekly === true, weekly => set({ weekly }))}
                    </div>

                    <h3 className="settings-menu-section-title">权限</h3>
                    <div className="menu-group">
                        {SCOPES.map(([key, label]) => toggle(`可以看${label}`, config[key], v => set({ [key]: v })))}
                        {toggle("可以调用聊天工具箱", config.tools === true, tools => set({ tools }))}
                        <p className="menu-group-desc">最多取最近 4 个其他会话各 6 条消息、8 条一起听记录。隐藏的私聊也会从听歌记录中排除。</p>
                    </div>
                    <details>
                        <summary className="settings-menu-section-title">工具权限单（已选 {tools.filter(t => allowed.includes(t.key)).length}）</summary>
                        <div className="menu-group">
                            <p className="menu-group-desc">每个动作都需要你确认，工具结果会交给该角色的聊天接口。组合工具还要勾选子动作，脚本步骤不执行。重名动作会被拦截。</p>
                            {!tools.length && <p className="menu-group-desc">工具箱里还没有开启的工具</p>}
                            {tools.map(t => toggle(t.label + " · " + t.source, allowed.includes(t.key), v => set({ allowed: v ? [...allowed, t.key] : allowed.filter(k => k !== t.key) }), !config.tools))}
                        </div>
                    </details>
                    <details>
                        <summary className="settings-menu-section-title">不给 TA 看的聊天（{others.filter(o => hidden.includes(o.id)).length}）</summary>
                        <div className="menu-group">{others.map(o => toggle(o.name, hidden.includes(o.id), v => set({ hidden: v ? [...hidden, o.id] : hidden.filter(id => id !== o.id) })))}</div>
                    </details>

                    <h3 className="settings-menu-section-title">回应和互动</h3>
                    <div className="menu-group">
                        <div className="menu-item"><input type="text" className="ui-input" style={{ width: "100%" }} value={reply} onChange={e => setReply(e.target.value)} placeholder="想对 TA 说什么（可不填）" /></div>
                        {action("解释", () => act(() => respondToInspect(sessionId, "explain", reply)), busy)}
                        {action("撒娇", () => act(() => respondToInspect(sessionId, "coax", reply)), busy)}
                        {action("现在写周报", () => act(() => weeklyReport(sessionId, config)), busy || !(config.chats || config.music))}
                        {action("让 TA 邀请我看手机", () => act(() => inviteToMyPhone(sessionId)), busy)}
                        {action("打开查手机", () => { onClose(); window.dispatchEvent(new CustomEvent("open-app", { detail: { appId: "checkphone" } })); })}
                        {status && <p className="menu-group-desc">{status}</p>}
                    </div>

                    <details>
                        <summary className="settings-menu-section-title">工具调用记录（{log.length}）</summary>
                        <div className="menu-group">
                            {log.map((l, i) => <p key={i} className="menu-group-desc" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{l.at}{"\n"}{l.text}</p>)}
                            {log.length > 0 && action("清空记录", () => { clearInspectLog(sessionId); setLog([]); })}
                        </div>
                    </details>
                </div>
            </PageShell>
        </div>,
        document.body,
    );
}

/** 聊天页顶部的查看状态条：查看中才出现 */
export function PhoneInspectBanner({ sessionId, onClick }: { sessionId: string; onClick: () => void }) {
    const view = useSyncExternalStore(subscribeInspectStatus, () => getInspectStatus(sessionId), () => undefined);
    if (view?.state !== "viewing") return null;
    return <button type="button" className="ui-status-tag" aria-live="polite" onClick={onClick} style={{ position: "absolute", top: "calc(var(--page-header-safe-top, 48px) + 52px)", left: "50%", transform: "translateX(-50%)", zIndex: 30, whiteSpace: "nowrap" }}>TA 正在查看你的手机…</button>;
}

export function InspectHost() {
    const pending = useSyncExternalStore(subscribeApproval, pendingApproval, () => null);
    useEffect(() => {
        const check = () => {
            if (!document.hidden && isChatStorageHydrated()) void runDueInspections();
        };
        check();
        const interval = window.setInterval(check, 30000);
        document.addEventListener("visibilitychange", check);
        return () => {
            pendingApproval()?.decide(false);
            window.clearInterval(interval);
            document.removeEventListener("visibilitychange", check);
        };
    }, []);
    if (!pending) return null;
    return createPortal(
        <div role="alertdialog" aria-modal="true" aria-label="工具执行确认" className="modal-overlay" style={{ zIndex: 2147483647 }} onKeyDown={e => { if (e.key === "Escape") pending.decide(false); }}>
            <div className="modal-dialog" style={{ maxWidth: "92vw", overflowWrap: "anywhere" }}>
                <div className="modal-header"><h3 className="modal-title">查我手机 · {pending.partner}</h3></div>
                <div className="modal-body" style={{ maxHeight: "55dvh", overflow: "auto", width: "100%" }}>
                    <strong>{pending.label}</strong>
                    <pre style={{ whiteSpace: "pre-wrap", fontSize: 13, margin: "10px 0" }}>{pending.args}</pre>
                    <p>执行结果将交给 TA 的聊天接口。切出应用或两分钟未确认会拒绝。</p>
                </div>
                <div className="modal-footer">
                    <button type="button" autoFocus className="ui-btn ui-btn-ghost" onClick={() => pending.decide(false)}>拒绝</button>
                    <button type="button" className="ui-btn ui-btn-action" onClick={e => { if (e.detail <= 1) pending.decide(true); }}>仅允许这一次</button>
                </div>
            </div>
        </div>, document.body,
    );
}
