import { loadApiConfigs, loadBindingConfig, resolveBinding } from "./settings-storage";
import { buildProviderRequest, parseProviderResponse } from "./llm-provider-adapter";
import { fetchLlmPayload } from "./llm-http";
import { resolveCloudSttConfig, transcribeAudioBlob } from "./stt-cloud";
import { saveChatImageToIndexedDB } from "./chat-asset-storage";
import type { PickedPhoto } from "./chat-image-utils";

type Image = { type: "image_url"; image_url: { url: string; detail: "low" | "high" } };

function shrink(source: CanvasImageSource, w: number, h: number): Image {
    const scale = Math.min(1, 768 / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
    return { type: "image_url", image_url: { url: canvas.toDataURL("image/jpeg", 0.7), detail: "low" } };
}

const MAX_FRAMES = 5;

async function videoFrames(blob: Blob, interval: number): Promise<Image[]> {
    const video = document.createElement("video");
    const url = URL.createObjectURL(blob);
    const wait = (event: string) => new Promise<void>((ok, fail) => {
        const timer = setTimeout(() => fail(new Error("视频读取超时")), 15_000);
        video.addEventListener("error", () => { clearTimeout(timer); fail(new Error("视频读取失败")); }, { once: true });
        video.addEventListener(event, () => { clearTimeout(timer); ok(); }, { once: true });
    });
    try {
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";
        const ready = wait("loadeddata");
        video.src = url;
        await ready;
        const frames: Image[] = [];
        // 按间隔抽帧；超过上限时在整段里均匀抽
        const duration = Number.isFinite(video.duration) ? video.duration : 1;
        const count = Math.min(MAX_FRAMES, Math.max(3, Math.ceil(duration / interval)));
        for (let i = 0; i < count; i++) {
            const seeked = wait("seeked");
            video.currentTime = duration * (i + 0.5) / count;
            await seeked;
            frames.push(shrink(video, video.videoWidth, video.videoHeight));
        }
        return frames;
    } finally {
        URL.revokeObjectURL(url);
    }
}

// 只在确认发送后分析实况。识别失败时保留原图和可回放视频。
export async function preparePhoto(characterId: string, photo: PickedPhoto) {
    if (!photo.video) return { label: "" };
    const video = photo.video;
    const liveVideoRef = await saveChatImageToIndexedDB(video);
    const describe = async () => {
        const slot = resolveBinding(loadBindingConfig(), characterId, "chat");
        const config = loadApiConfigs().find(c => c.id === slot.apiConfigId);
        if (!config?.enableImageRecognition) return "";
        const images = await videoFrames(video, 0.5);
        const payload = buildProviderRequest(config, null, [{ role: "user", content: [
            { type: "text", text: "用中文简述按时间排列的实况画面和变化，只描述看到的内容，100 字以内。" }, ...images,
        ] }]);
        const res = await fetchLlmPayload(payload);
        if (!res.ok) return "";
        return parseProviderResponse(payload.providerKind, await res.json()).content?.trim() || "";
    };
    const stt = resolveCloudSttConfig(characterId);
    const [seen, heard] = await Promise.all([
        describe().catch(() => ""),
        stt && photo.audio ? transcribeAudioBlob(photo.audio, stt).catch(() => "") : "",
    ]);
    return { liveVideoRef, label: ["实况照片", seen.slice(0, 400), heard && "声音：" + heard.slice(0, 500)].filter(Boolean).join(" · ") };
}
