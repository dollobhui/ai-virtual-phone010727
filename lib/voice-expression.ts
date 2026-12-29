// Adapted from Yyk-Y2k/ai-virtual-phone-Y2Kversion @ c49730e (AGPL-3.0-only), 2026-12-29.
import { loadBindingConfig, loadVoiceConfigs, resolveBinding } from "./settings-storage";
import { elevenLabsVoiceInstruction } from "./voice-guides/elevenlabs";

const expressiveModels = new Set(["eleven_v3", "eleven_v4", "eleven_v4_turbo"]);
export function supportsVoiceExpression(provider: string, model: string | undefined): boolean {
    return provider === "ElevenLabs" && expressiveModels.has(model?.trim() || "");
}
export function voiceExpressionInstruction(characterIds: string[], call = false): string {
    const bindings = loadBindingConfig();
    const configs = loadVoiceConfigs();
    const elevenIds: string[] = [];
    for (const id of new Set(characterIds)) {
        const slot = resolveBinding(bindings, id, "chat");
        const config = configs.find(item => item.id === slot.voiceConfigId);
        if (!config?.enableTTS || !config.defaultVoice?.trim() || !config.apiKey?.trim() || !supportsVoiceExpression(config.provider, config.model)) continue;
        elevenIds.push(id);
    }
    return elevenIds.length ? elevenLabsVoiceInstruction(elevenIds, call) : "";
}

// A separate marker avoids nested [] breaking the existing voice-message envelope.
const marker = /\{voice\s*[:：]\s*([^{}]*)\}/gi;
const directionAliases: Record<string, string> = {
    "呼气": "exhales", "叹气": "sighs", "叹息": "sighs", "深吸气": "inhales deeply",
    "短停顿": "short pause", "长停顿": "long pause", "停顿": "pause",
    "低沉": "low tone", "清嗓子": "clears throat", "清嗓": "clears throat",
    "轻笑": "chuckles", "笑": "laughs", "耳语": "whispers", "喊叫": "shouting",
};
export function voiceDisplayText(text: string): string {
    return text.replace(marker, "").trim();
}
export function voiceSpeechText(text: string): string {
    return text.replace(marker, (_whole, direction: string) => {
        const value = direction.trim();
        const translated = Object.hasOwn(directionAliases, value) ? directionAliases[value] : undefined;
        if (translated) return `[${translated}]`;
        // Unknown malformed directions must never become spoken dialogue.
        return /^[a-zA-Z][a-zA-Z ,'-]{0,100}$/.test(value) ? `[${value}]` : "";
    }).trim();
}

/** Keep prior authored vocal/scene cues available to the next model turn. */
export function voiceHistoryText(transcript: string, authoredSpeech?: string): string {
    if (!authoredSpeech) return transcript || "语音消息";
    const withMarkers = voiceSpeechText(authoredSpeech)
        .replace(/\[([a-zA-Z][a-zA-Z ,'-]{0,100})\]/g, "{voice:$1}");
    const normalized = (text: string) => voiceDisplayText(text).replace(/\s+/g, " ").trim();
    return normalized(withMarkers) === normalized(transcript) ? withMarkers : transcript || "语音消息";
}
