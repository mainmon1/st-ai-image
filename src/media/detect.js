/**
 * 「自动识别」：用户只填地址和 Key，按地址的域名认出是哪家生图服务。
 * 认不出的一律当 OpenAI 兼容（各中转站、new-api、one-api 都是这种）。
 * 纯函数，页面加载就会用到，不碰网络。
 */

/** 下拉框里单独列出的：要填工作流、令牌格式或本地参数，没法和别家合并。其余都藏进「自动识别」。 */
export const STANDALONE = {
    image: ['auto', 'novelai', 'comfyui', 'sdwebui'],
};

export const AUTO_LABEL = '自动识别（填地址和 Key 就行）';

const RULES = {
    image: [
        [/(^|\.)novelai\.net$/, 'novelai'],
        [/(^|\.)minimaxi?\.(cn|com|chat)$/, 'minimax'],
        [/(^|\.)dashscope(-intl)?\.aliyuncs\.com$/, 'dashscope'],
        [/(^|\.)stability\.ai$/, 'stability'],
        [/(^|\.)pollinations\.ai$/, 'pollinations'],
        [/(^|\.)aihorde\.net$/, 'horde'],
        [/(^|\.)fal\.(run|ai)$/, 'fal'],
        [/(^|\.)replicate\.com$/, 'replicate'],
        [/(^|\.)generativelanguage\.googleapis\.com$/, 'gemini'],
        [/(^|\.)openrouter\.ai$/, 'chat'],
    ],
};

const hostOf = (base) => {
    try { return new URL(String(base || '').trim()).hostname.toLowerCase(); } catch { return ''; }
};

/** 按地址认生图服务；认不出返回 'auto'（依次试 OpenAI 兼容接口）。 */
export function detectProvider(kind, base) {
    if (kind !== 'image') return 'auto';
    const host = hostOf(base);
    for (const [re, id] of RULES.image) if (host && re.test(host)) return id;
    return 'auto';
}

/** 下拉框里要不要列出来：单独列的、或者当前正在用的老选项。 */
export const listed = (kind, value, current) => (STANDALONE[kind] || []).includes(value) || value === current;
