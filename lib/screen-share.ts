// 应用内共享屏幕：读取用户眼前看得到的文字交给角色（手机浏览器不允许网页录制整个屏幕）
let sessionId: string | null = null;
const listeners = new Set<() => void>();

export const getScreenShare = () => sessionId;
export const subscribeScreenShare = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function setScreenShare(next: string | null) {
    sessionId = next;
    listeners.forEach(fn => fn());
}

const SKIP = "[data-screen-share],script,style,noscript,input,textarea,select,[contenteditable],[aria-hidden=true],[hidden],[data-private],.mini-app-window,.modal-overlay";

/** 元素中心点在屏幕内、且没有被别的页面盖住 */
function isOnScreen(el: Element, rect: DOMRect): boolean {
    if (rect.width < 1 || rect.height < 1) return false;
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
    const style = getComputedStyle(el);
    if (style.visibility !== "visible") return false;
    for (let node: Element | null = el; node; node = node.parentElement) {
        if (getComputedStyle(node).opacity === "0") return false;
    }
    // 忽略共享小窗本身，它挡住的内容仍算看得到
    const hit = document.elementsFromPoint(x, y).find(node => !node.closest("[data-screen-share]"));
    return Boolean(hit && (el.contains(hit) || hit === el));
}

export function readScreenText(): string {
    const root = document.querySelector('[data-ui="phone-screen"]');
    if (!root || document.hidden || root.hasAttribute("data-private")) return "";
    const out: string[] = [];
    const add = (text: string) => {
        const clean = text.replace(/\s+/g, " ").trim().replace(/\b(sk|ghp|github_pat|AIza)[-_A-Za-z0-9]{16,}/g, "[密钥已隐藏]");
        if (clean && out[out.length - 1] !== clean) out.push(clean);
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            return node instanceof Element && node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
        },
    });
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node instanceof Text) {
            const el = node.parentElement;
            if (!el || !node.textContent?.trim() || el.closest(SKIP)) continue;
            range.selectNodeContents(node);
            if (isOnScreen(el, range.getBoundingClientRect())) add(node.textContent);
        } else if (node instanceof HTMLImageElement && node.alt && isOnScreen(node, node.getBoundingClientRect())) {
            add(`[图片：${node.alt}]`);
        }
    }
    return out.join("\n").slice(0, 3000);
}
