/** Protocol adapters. No SDK, timers, DOM or network at module load. */
import { needsKey } from './keys.js';
import { vendorFor, vendorPlan } from './vendors.js';

export { isLocalBase, needsKey } from './keys.js';
export const PROVIDERS = {
    image: { openai: 'OpenAI / 兼容生图', chat: 'OpenAI Chat 生图', gemini: 'Gemini 原生', fal: 'fal', replicate: 'Replicate', comfyui: 'ComfyUI（自建）', sdwebui: 'SD WebUI（A1111 / Forge，自建）' },
};

export const DEFAULT_BASES = {
    openai: 'https://api.openai.com/v1', chat: 'https://api.openai.com/v1',
    gemini: 'https://generativelanguage.googleapis.com/v1beta',
    fal: 'https://queue.fal.run', replicate: 'https://api.replicate.com/v1',
};

export function safeUrl(value) {
    const url = new URL(String(value));
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('地址必须是无内嵌凭据的 HTTP(S) URL');
    return url.href;
}

export function apiRoot(base, provider) {
    let root = safeUrl(base || DEFAULT_BASES[provider]).replace(/\/+$/, '');
    const parsed = new URL(root);
    if (parsed.search || parsed.hash) throw new Error('API 地址不能包含查询参数或锚点');
    const suffix = provider === 'gemini' ? 'v1beta' : 'v1';
    if (provider !== 'fal' && !/\/v\d+(?:beta\d*)?$/.test(root)) root += `/${suffix}`;
    return root;
}

export function extraParams(value) {
    const data = typeof value === 'string' ? JSON.parse(value || '{}') : (value || {});
    if (Array.isArray(data) || typeof data !== 'object' || data === null) throw new Error('额外参数必须是 JSON 对象');
    for (const key of ['__proto__', 'constructor', 'prototype']) if (Object.hasOwn(data, key)) throw new Error('额外参数包含非法字段');
    return data;
}

const path = (value) => String(value).split('/').map((part) => {
    if (!part || part === '.' || part === '..') throw new Error('模型路径无效');
    return encodeURIComponent(part);
}).join('/');

/** Result includes polling contract, so the client never guesses endpoints. */
export function buildRequest(kind, config, prompt) {
    // 原生接口的各家（MiniMax、百炼……）由 vendors.js 构造
    if (vendorFor(kind, config.provider)) return { ...vendorPlan(kind, config, prompt), queue: !!vendorFor(kind, config.provider).task };
    const { provider, model, key, size } = config;
    if (kind !== 'image' || !PROVIDERS.image[provider]) throw new Error('不支持的生图服务');
    if (!String(key || '').trim() && needsKey(provider, config.base)) throw new Error('请填写此服务的 API Key');
    if (!String(prompt || '').trim()) throw new Error('请输入生成内容');
    if (prompt.length > 20000) throw new Error('输入过长，请分段生成');
    if (!model?.trim()) throw new Error('请填写模型名称或模型路径');
    const root = apiRoot(config.base, provider);
    const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
    const extra = extraParams(config.extra);
    let url, body, binary = false, queue = false;

    if (provider === 'fal' || provider === 'replicate') {
        queue = true;
        const input = { ...extra, prompt };
        if (provider === 'fal') {
            headers.Authorization = `Key ${key}`;
            url = `${root}/${path(model)}`;
            body = input;
        } else if (model.includes(':')) {
            url = `${root}/predictions`;
            body = { version: model.split(':').pop(), input };
        } else {
            if (model.split('/').length !== 2) throw new Error('Replicate 模型需填 owner/name 或 owner/name:version');
            url = `${root}/models/${path(model)}/predictions`;
            body = { input };
        }
    } else if (provider === 'gemini') {
        delete headers.Authorization;
        headers['x-goog-api-key'] = key;
        url = `${root}/models/${encodeURIComponent(model.replace(/^models\//, ''))}:generateContent`;
        body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...extra } };
    } else if (provider === 'chat') {
        url = `${root}/chat/completions`;
        body = { model, messages: [{ role: 'user', content: prompt }], modalities: ['text', 'image'], ...extra, stream: false };
    } else {
        url = `${root}/images/generations`;
        body = { model, prompt, n: 1, ...(size && size !== 'auto' ? { size } : {}), ...extra };
    }
    if (!String(key || '').trim()) for (const name of ['Authorization', 'x-goog-api-key']) delete headers[name];
    return { url, root, provider, headers, binary, queue, body: typeof body === 'string' || body instanceof FormData ? body : JSON.stringify(body) };
}

export function trustedTaskUrl(value, root) {
    const url = safeUrl(value);
    if (new URL(url).origin !== new URL(root).origin) throw new Error('任务地址跨域，已阻止发送 API Key');
    return url;
}

export function taskLinks(data, request) {
    const { root, provider } = request;
    if (provider === 'fal') return {
        status: trustedTaskUrl(data.status_url, root), result: trustedTaskUrl(data.response_url, root),
    };
    const id = data.id;
    if (!id || !/^[\w.:-]+$/.test(id)) throw new Error('服务未返回有效任务 ID');
    const safeId = encodeURIComponent(id);
    return { status: `${root}/predictions/${safeId}`, result: null };
}

export function taskState(data) {
    return String(data.status || '').toLowerCase();
}

export function mediaUrl(data, kind) {
    const output = data?.output;
    const item = data?.images?.[0];
    const candidate = item?.url || (typeof item === 'string' ? item : null)
        || (Array.isArray(output) ? output[0] : typeof output === 'string' ? output : output?.url)
        || data?.url || data?.data?.[0]?.url;
    return candidate ? safeUrl(candidate) : null;
}
