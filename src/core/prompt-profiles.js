/**
 * 「AI 自动出图」的系统提示词按接口各存一份：settings.promptProfiles.image[接口] = 文本。
 * 某个接口还没存过时，沿用旧的全局提示词（systemPrompt），不会丢老内容。
 * 图片走 ComfyUI 时按工作流再分一层：键「comfyui@工作流名」，没存过就用「comfyui」那份。
 * 存储格式与完整版一致，旧设置直接沿用。
 */
import { baseProvider, profileKey } from './library.js';

export const promptProvider = (s) => s?.imageProvider || 'auto';

/** 实际存取用的键：ComfyUI 时带上当前工作流，其余就是接口名。 */
export const promptProfileKey = (s, provider = promptProvider(s)) => profileKey(s, provider);

export function readSectionPrompt(s, provider = promptProvider(s)) {
    const all = s?.promptProfiles?.image;
    const own = all?.[promptProfileKey(s, provider)];
    if (typeof own === 'string') return own;
    const saved = all?.[baseProvider(provider)];
    return typeof saved === 'string' ? saved : String(s?.systemPrompt ?? '');
}

export function writeSectionPrompt(s, provider, text) {
    const all = { ...(s?.promptProfiles || {}) };
    all.image = { ...(all.image || {}), [promptProfileKey(s, provider)]: String(text ?? '').slice(0, 200000) };
    return { ...s, promptProfiles: all };
}
