// 以来源、稳定 ID、动作名绑定授权，不把套件权限扩给之后新增的动作。
import { getInternalCapability, getInternalCapabilitySubToolDefinitions } from "./internal-capability-storage";
import { getEnabledTools } from "./tool-storage";
import { executeToolCalls, type ToolCall, type ToolExecutionHint } from "./tool-executor";

type Access = { key: string; name: string; label: string; description: string; schema: string; source: "internal" | "rest" | "composite" | "mcp" | "custom_app"; id: string };

export function inspectionTools() {
    const list: Access[] = [];
    for (const t of getEnabledTools("chat")) {
        const add = (source: Access["source"], id: string, name: string, description: string, schema: string) => {
            const label = (name === t.name ? name : t.name + " · " + name).replace(/[\u202A-\u202E\u2066-\u2069]/g, "");
            list.push({ key: JSON.stringify([source, id, name]), name, label, description, schema, source, id });
        };
        if (t.source === "internal") {
            const capability = getInternalCapability(t.sourceId);
            const items = capability && getInternalCapabilitySubToolDefinitions(capability);
            for (const item of items?.length ? items : [t]) add("internal", t.sourceId, item.name, item.description, item.parameterSchema);
        } else if (t.source === "mcp_server") {
            for (const item of t.mcpTools ?? []) add("mcp", t.sourceId, item.name, item.description, JSON.stringify(item.inputSchema));
        } else if (t.source === "rest_package" || t.source === "composite_package") {
            for (const item of t.restTools ?? t.compositeTools ?? []) add(t.restTools ? "rest" : "composite", item.id, item.name, item.description, item.parameterSchema);
        } else if (t.source === "custom_app_package") {
            for (const item of t.customAppTools ?? []) add("custom_app", item.appId + ":" + item.id, item.name, item.description || "", JSON.stringify(item.parameterSchema || {}));
        } else {
            add(t.source, t.sourceId, t.name, t.description, t.parameterSchema);
        }
    }
    return list;
}

type Approval = { partner: string; label: string; args: string; decide: (yes: boolean) => void };
let approval: Approval | null = null;
const observers = new Set<() => void>();
export const pendingApproval = () => approval;
export function subscribeApproval(fn: () => void) { observers.add(fn); return () => { observers.delete(fn); }; }

function confirmAction(partner: string, label: string, args: string) {
    if (approval || document.hidden) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
        const decide = (yes: boolean) => {
            if (approval?.decide !== decide) return;
            approval = null;
            window.clearTimeout(timeout);
            document.removeEventListener("visibilitychange", deny);
            observers.forEach(fn => fn());
            resolve(yes && !document.hidden);
        };
        const deny = () => decide(false);
        const timeout = window.setTimeout(deny, 120000);
        document.addEventListener("visibilitychange", deny);
        approval = { partner, label, args, decide };
        observers.forEach(fn => fn());
    });
}

export async function runInspectedCalls(calls: ToolCall[], sessionId: string, partner: { id: string; name: string }, allowed: () => string[], record: (message: string) => void) {
    const results = [];
    let declined = false;
    const authorizeStep = async (call: ToolCall, hint: ToolExecutionHint): Promise<ToolExecutionHint | null> => {
        if (declined) return null;
        const resolve = () => {
            const matches = inspectionTools().filter(t => t.name === call.name);
            return matches.length === 1 ? matches[0] : null;
        };
        const tool = resolve();
        if (!tool || !allowed().includes(tool.key) ||
            (hint.toolType && hint.toolType !== "auto" && hint.toolType !== tool.source) ||
            (hint.toolId && hint.toolId !== tool.id) || (hint.serverId && hint.serverId !== tool.id)) {
            record("未授权或工具重名，已拦截：" + call.name);
            declined = true;
            return null;
        }
        const detail = JSON.stringify(call.args, null, 2);
        const yes = await confirmAction(partner.name, tool.label + " (" + tool.source + ")", detail);
        if (!yes || document.hidden || resolve()?.key !== tool.key || !allowed().includes(tool.key)) {
            declined = true;
            record("未执行：" + tool.label);
            return null;
        }
        record("已允许一次：" + tool.label);
        return { depth: hint.depth, toolType: tool.source, ...(tool.source === "mcp" ? { serverId: tool.id } : { toolId: tool.id }) };
    };
    for (const call of calls.slice(0, 4)) {
        if (declined || !call || typeof call.name !== "string" || !call.args || typeof call.args !== "object" || Array.isArray(call.args)) break;
        const [r] = await executeToolCalls([call], { appId: "chat", sessionId, characterId: partner.id, sourceEngine: "chat", authorizeStep });
        if (!declined) record((r.success ? "已执行：" : "执行失败：") + call.name);
        results.push({ name: call.name, ok: r.success, result: String(r.data ?? r.error ?? "").slice(0, 1200) });
    }
    return results;
}
