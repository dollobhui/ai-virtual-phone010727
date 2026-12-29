// Adapted from weiguzhi1112/float@0248b09, lib/presence.ts (AGPL-3.0-only).
import { getInternalCapability, PHONE_STATUS_ID } from "./internal-capability-storage";

const SEEN = "float-presence-last-seen";
export const PRESENCE_ONLINE = "float-presence-online";
let visit: { away: number; told: Set<string> } | undefined;

export function phoneStatusEnabled() {
    const option = getInternalCapability(PHONE_STATUS_ID);
    return option?.enabled && option.mode === "auto";
}

export function clearPresence() {
    visit = undefined;
    try { localStorage.removeItem(SEEN); } catch { /* 存储不可用 */ }
}

// 可见时定期记下时间，iOS 直接回收页面也能在下次启动时恢复。
export function trackPresence() {
    const stamp = () => {
        if (!phoneStatusEnabled()) return clearPresence();
        try { localStorage.setItem(SEEN, String(Date.now())); } catch { /* 存储不可用 */ }
    };
    const resume = () => {
        if (document.hidden) return;
        if (!phoneStatusEnabled()) return clearPresence();
        let last: number;
        try { last = Number(localStorage.getItem(SEEN)); } catch { return; }
        const away = Date.now() - last;
        stamp();
        if (Number.isFinite(last) && last > 0 && away >= 5 * 60_000) {
            visit = { away, told: new Set() };
            window.dispatchEvent(new Event(PRESENCE_ONLINE));
        }
    };
    const onVisibility = () => {
        if (document.hidden) {
            visit = undefined;
            stamp();
        } else resume();
    };
    resume();
    const timer = window.setInterval(() => { if (!document.hidden) stamp(); }, 30_000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", resume);
    return () => {
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("pageshow", resume);
    };
}

export async function phoneStatus() {
    const nav = navigator as Navigator & {
        getBattery?: () => Promise<{ level: number; charging: boolean }>;
        connection?: { type?: string };
    };
    let power = "读不到电量";
    try {
        const battery = await nav.getBattery?.();
        if (battery && Number.isFinite(battery.level)) {
            power = `手机电量 ${Math.round(battery.level * 100)}%，${battery.charging ? "充电中" : "未充电"}`;
        }
    } catch { /* 浏览器拒绝电量访问时仍显示网络 */ }
    const type = nav.connection?.type;
    const network = type === "wifi" ? "（Wi-Fi）" : type === "cellular" ? "（移动网络）" : "";
    return `${power}；${nav.onLine ? "网络已连接" + network : "没有网络"}`;
}

export async function presenceNotice(sessionId: string, visible: () => boolean) {
    const current = visit;
    if (!current || current.told.has(sessionId) || !visible() || !phoneStatusEnabled()) return;
    const status = await phoneStatus();
    // 电量请求期间可能已换聊天室、关闭功能或再次切到后台。
    if (current !== visit || current.told.has(sessionId) || !visible() || !phoneStatusEnabled()) return;
    current.told.add(sessionId);
    const min = Math.round(current.away / 60_000);
    const d = Math.floor(min / 1440), h = Math.floor(min % 1440 / 60);
    const duration = `${d ? d + "天" : ""}${h ? h + "小时" : ""}${min % 60}分钟`;
    return `上线了，离开了${duration}。${status}`;
}
