/**
 * 各家原生接口的适配器（和 OpenAI 协议不一样的那些）。client.js 的 runVendorJob 负责提交、轮询、代理、超时和续查，
 * 这里每家只写：怎么提交（create）、异步任务怎么查（task）、结果在哪（result）。
 *
 * 适配器字段：
 *   create(config, prompt) → { url, method?, headers?, body?, binary? }   config.extra 已解析成对象
 *   task?: { links(data, plan) → { status, statusBody?, id }, state(data) → 'done' | 'failed' | 其他（进行中，显示出来）,
 *            error?(data), progress?(data) → 0–100, firstDelay?, maxDelay? }
 *   result(data, { http, plan, config }) → { url } | { blob } | { contentRequest: { url, headers } }
 *   check?(data)          同步响应里的业务错误（HTTP 200 但失败）直接抛出
 *   keyOptional?          不填 Key 也能用（免费服务）
 *   noProxy?              请求体不是 JSON，不能走酒馆代理
 *
 * 各家接口格式来自官方文档（2026-09-28 查阅），跨域情况是同日用 http://tauri.localhost 来源实测的预检。
 */

export const DEFAULT_VENDOR_BASES = {
    image: {
        minimax: 'https://api.minimax.cn', dashscope: 'https://dashscope.aliyuncs.com', stability: 'https://api.stability.ai',
        pollinations: '', horde: 'https://aihorde.net',
    },
};

function root(base, fallback) {
    const raw = String(base || fallback || '').trim().replace(/\/+$/, '');
    let url;
    try { url = new URL(raw); } catch { throw new Error('API 地址无效'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('地址必须是无内嵌凭据的 HTTP(S) URL');
    if (url.search || url.hash) throw new Error('API 地址不能包含查询参数或锚点');
    return raw;
}

/** 「1024x1024」→ [1024, 1024]；认不出用 fallback。 */
export function sizeOf(size, fallback = [1024, 1024]) {
    const m = /^\s*(\d{2,5})\s*[x×*]\s*(\d{2,5})\s*$/i.exec(String(size ?? ''));
    return m ? [Number(m[1]), Number(m[2])] : fallback;
}

/** 宽高 → 列表里最接近的比例（各家只收固定比例时用）。 */
export function nearestRatio(size, ratios) {
    const [w, h] = sizeOf(size);
    const target = Math.log(w / h);
    return ratios.reduce((best, r) => {
        const [a, b] = r.split(':').map(Number);
        return Math.abs(Math.log(a / b) - target) < Math.abs(Math.log(best.split(':').map(Number).reduce((x, y) => x / y)) - target) ? r : best;
    });
}

const bearer = (key) => (String(key || '').trim() ? { Authorization: `Bearer ${String(key).trim()}` } : {});
const json = { 'Content-Type': 'application/json' };
const pickSeed = (extra) => (Number(extra.seed) > 0 ? Number(extra.seed) : undefined);
const dataUrl = (base64, type = 'image/png') => (String(base64).startsWith('data:') ? String(base64) : `data:${type};base64,${base64}`);

/** 从 base64 串前几个字节认图片格式（各家常不告诉你是 png 还是 jpeg）。 */
export function imageTypeOfBase64(base64) {
    const head = String(base64).slice(0, 16);
    if (head.startsWith('iVBOR')) return 'image/png';
    if (head.startsWith('/9j/')) return 'image/jpeg';
    if (head.startsWith('UklGR')) return 'image/webp';
    if (head.startsWith('R0lGOD')) return 'image/gif';
    return 'image/png';
}

/* ================= 图片 ================= */

const IMAGE = {
    // MiniMax image-01：同步，要 base64 省得 24 小时后链接失效。业务错误在 base_resp 里（HTTP 仍是 200）
    minimax: {
        create: ({ base, model, size, extra, negative }, prompt) => {
            const [width, height] = sizeOf(size);
            return {
                url: `${root(base, DEFAULT_VENDOR_BASES.image.minimax)}/v1/image_generation`,
                headers: json,
                body: {
                    model: model || 'image-01', prompt: negative ? `${prompt}\n\n避免：${negative}` : prompt,
                    width: Math.round(width / 8) * 8, height: Math.round(height / 8) * 8, response_format: 'base64', n: 1, prompt_optimizer: false,
                    ...(pickSeed(extra) ? { seed: pickSeed(extra) } : {}), ...extra,
                },
            };
        },
        check: minimaxCheck,
        result: (data) => {
            const b64 = data?.data?.image_base64?.[0];
            if (b64) return { url: dataUrl(b64, imageTypeOfBase64(b64)) };
            const url = data?.data?.image_urls?.[0];
            return url ? { url } : null;
        },
    },

    // 阿里云百炼：qwen-image 系列走同步 multimodal-generation；万相（wan*）走异步任务。尺寸写成 1024*1024
    dashscope: {
        create: ({ base, model, size, extra, negative }, prompt) => {
            const r = root(base, DEFAULT_VENDOR_BASES.image.dashscope);
            const m = model || 'wan2.2-t2i-flash';
            const [w, h] = sizeOf(size);
            const parameters = { size: `${w}*${h}`, n: 1, prompt_extend: false, watermark: false, ...(pickSeed(extra) ? { seed: pickSeed(extra) } : {}), ...extra };
            if (/^qwen-image/i.test(m)) {
                return {
                    url: `${r}/api/v1/services/aigc/multimodal-generation/generation`, headers: json,
                    body: { model: m, input: { messages: [{ role: 'user', content: [{ text: prompt }] }] }, parameters: { ...(negative ? { negative_prompt: negative } : {}), ...parameters } },
                };
            }
            return {
                url: `${r}/api/v1/services/aigc/text2image/image-synthesis`, headers: { ...json, 'X-DashScope-Async': 'enable' },
                body: { model: m, input: { prompt, ...(negative ? { negative_prompt: negative } : {}) }, parameters },
            };
        },
        check: dashscopeCheck,
        task: {
            // 同步的 qwen-image 直接带结果回来，没有 task_id：links 返回 null 表示不用查
            links: (data, plan) => {
                const id = data?.output?.task_id;
                if (!id) return null;
                return { id, status: `${new URL(plan.url).origin}/api/v1/tasks/${encodeURIComponent(id)}` };
            },
            state: dashscopeState,
            error: (data) => data?.output?.message || data?.message,
        },
        result: (data) => {
            const url = data?.output?.results?.find?.((r) => r.url)?.url || data?.output?.choices?.[0]?.message?.content?.find?.((c) => c.image)?.image;
            return url ? { url } : null;
        },
    },

    // Stability：multipart 表单，要 JSON（base64）回来。模型栏填 core / ultra / sd3.5-large 等
    stability: {
        noProxy: true,
        create: ({ base, model, size, extra, negative }, prompt) => {
            const m = String(model || 'core').trim();
            const endpoint = /^sd3/i.test(m) ? 'sd3' : m === 'ultra' ? 'ultra' : 'core';
            const form = new FormData();
            form.append('prompt', prompt);
            if (negative) form.append('negative_prompt', negative);
            form.append('aspect_ratio', nearestRatio(size, ['21:9', '16:9', '3:2', '5:4', '1:1', '4:5', '2:3', '9:16', '9:21']));
            form.append('output_format', 'png');
            if (endpoint === 'sd3') form.append('model', m);
            for (const [k, v] of Object.entries(extra)) form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
            return { url: `${root(base, DEFAULT_VENDOR_BASES.image.stability)}/v2beta/stable-image/generate/${endpoint}`, headers: { Accept: 'application/json' }, body: form };
        },
        check: (data) => { if (data?.finish_reason === 'CONTENT_FILTERED') throw new Error('Stability 判定内容违规，返回的是模糊图，没有保存'); },
        result: (data) => (data?.image ? { url: dataUrl(data.image, imageTypeOfBase64(data.image)) } : null),
    },

    // Pollinations：GET 直接回图片。2026-09-28 实测：新域名 gen.pollinations.ai 必须带 Key，
    // 旧的 image.pollinations.ai/prompt/ 还能匿名用。地址留空就按有没有 Key 自动选
    pollinations: {
        keyOptional: true,
        create: ({ base, key, model, size, extra, negative }, prompt) => {
            const [width, height] = sizeOf(size);
            const text = negative ? `${prompt}. Avoid: ${negative}` : prompt;
            const query = new URLSearchParams({ width, height, seed: String(pickSeed(extra) ?? Math.floor(Math.random() * 2 ** 31)), nologo: 'true', ...(model ? { model } : {}) });
            for (const [k, v] of Object.entries(extra)) if (k !== 'seed') query.set(k, String(v));
            const hasKey = !!String(key || '').trim();
            const r = root(base, hasKey ? 'https://gen.pollinations.ai' : 'https://image.pollinations.ai');
            const path = /image\.pollinations\.ai$/i.test(new URL(r).host) ? 'prompt' : 'image';
            return { url: `${r}/${path}/${encodeURIComponent(text).slice(0, 6000)}?${query}`, method: 'GET', headers: bearer(key), binary: true };
        },
        result: async (blob) => ({ url: await blobToDataUrl(blob) }),
    },

    // AI Horde：众包免费算力，匿名 Key 是 0000000000（排队慢）。异步：check 查进度，status 取结果
    horde: {
        keyOptional: true,
        auth: (key) => ({ apikey: String(key || '').trim() || '0000000000', 'Client-Agent': 'st-ai-image:2:https://github.com/sooya7/st-ai-image' }),
        create: ({ base, key, model, size, extra, negative }, prompt) => {
            const [w, h] = sizeOf(size, [512, 768]);
            const snap = (v) => Math.max(64, Math.min(3072, Math.round(v / 64) * 64));
            const { params = {}, ...top } = extra;
            return {
                url: `${root(base, DEFAULT_VENDOR_BASES.image.horde)}/api/v2/generate/async`,
                headers: json,
                body: {
                    prompt: negative ? `${prompt} ### ${negative}` : prompt,
                    params: { width: snap(w), height: snap(h), steps: 25, cfg_scale: 7, sampler_name: 'k_euler_a', n: 1, ...(pickSeed(extra) ? { seed: String(pickSeed(extra)) } : {}), ...params },
                    models: model ? [model] : [], nsfw: true, censor_nsfw: false, r2: true, ...top,
                },
            };
        },
        task: {
            firstDelay: 4000,
            links: (data, plan) => {
                if (!data?.id) throw new Error(`AI Horde 没有接下任务：${data?.message || '未知原因'}`);
                const r = new URL(plan.url).origin;
                return { id: data.id, status: `${r}/api/v2/generate/check/${encodeURIComponent(data.id)}` };
            },
            state: (d) => (d?.faulted ? 'failed' : d?.is_possible === false ? 'failed' : d?.done ? 'done' : d?.queue_position > 0 ? `排队第 ${d.queue_position} 位` : d?.wait_time ? `约 ${d.wait_time} 秒` : 'processing'),
            error: (d) => (d?.is_possible === false ? '现在没有能跑这个模型/尺寸的 worker，换个模型或调小尺寸' : d?.message),
        },
        result: async (data, { http, plan, links }) => {
            const status = await http(`${String(plan.url).replace(/\/async$/, '')}/status/${encodeURIComponent(links.id)}`);
            const img = status?.generations?.[0]?.img;
            if (status?.generations?.[0]?.censored) throw new Error('AI Horde 的 worker 屏蔽了这张图');
            if (!img) return null;
            return /^https?:/i.test(img) ? { url: img } : { url: dataUrl(img, 'image/webp') };
        },
    },
};

/* ================= 共用的判定 ================= */

function minimaxCheck(data) {
    const code = data?.base_resp?.status_code;
    if (code !== undefined && code !== 0) {
        const hint = { 1002: '请求太频繁', 1004: 'Key 无效', 1008: '余额不足', 1026: '内容违规', 1027: '内容违规', 2013: '参数不对', 2049: 'Key 无效' }[code];
        const error = new Error(`MiniMax 报错 ${code}${hint ? `（${hint}）` : ''}：${data.base_resp.status_msg || ''}`);
        error.terminal = true;
        throw error;
    }
}

function dashscopeCheck(data) {
    if (data?.code && !data?.output) throw new Error(`百炼报错 ${data.code}：${data.message || ''}`);
}

function dashscopeState(data) {
    const s = String(data?.output?.task_status || '').toUpperCase();
    if (!data?.output?.task_id && (data?.output?.results || data?.output?.choices)) return 'done';
    if (s === 'SUCCEEDED') return 'done';
    if (['FAILED', 'CANCELED', 'UNKNOWN'].includes(s)) return 'failed';
    return s.toLowerCase() || 'pending';
}

async function blobToDataUrl(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${blob.type || 'image/png'};base64,${btoa(bin)}`;
}

/* ================= 注册表 ================= */

const ADAPTERS = { image: IMAGE };

export const vendorFor = (kind, provider) => ADAPTERS[kind]?.[provider] || null;

/** 生成提交计划；和 buildRequest 一样先校验，续查老任务时也用它重建请求头。 */
export function vendorPlan(kind, config, prompt) {
    const adapter = vendorFor(kind, config.provider);
    if (!adapter) throw new Error('不支持的服务');
    if (!adapter.keyOptional && !String(config.key || '').trim()) throw new Error('请填写此服务的 API Key');
    if (!String(prompt || '').trim()) throw new Error('请输入生成内容');
    if (prompt.length > 20000) throw new Error('输入过长，请分段生成');
    let extra = config.extra ?? {};
    if (typeof extra === 'string') {
        try { extra = JSON.parse(extra || '{}'); } catch { throw new Error('额外参数必须是 JSON 对象'); }
    }
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) throw new Error('额外参数必须是 JSON 对象');
    for (const key of ['__proto__', 'constructor', 'prototype']) if (Object.hasOwn(extra, key)) throw new Error('额外参数包含非法字段');
    const request = adapter.create({ ...config, extra }, prompt);
    const url = new URL(request.url);
    const body = request.body === undefined || typeof request.body === 'string' || request.body instanceof FormData ? request.body : JSON.stringify(request.body);
    // headers 是鉴权头，每次请求（提交、轮询、取结果）都带；createHeaders 只在提交时带：
    // 有的查询接口跨域只放行 Authorization，多带 Content-Type 或百炼的异步开关就会被浏览器拦下
    const auth = adapter.auth ? adapter.auth(config.key, config) : adapter.keyOptional && !String(config.key || '').trim() ? {} : bearer(config.key);
    return {
        url: url.href, method: request.method || 'POST', root: url.origin, provider: config.provider, kind,
        headers: auth, createHeaders: request.headers || {}, body, binary: !!request.binary,
    };
}
