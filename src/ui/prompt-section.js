/**
 * 生图页底部的「AI 自动出图」区块：注入开关 + 系统提示词（默认折叠）。
 */
import { DEFAULT_SYSTEM_PROMPT } from '../core/constants.js';
import { registerSystemPrompt } from '../inline/scanner.js';
import { getSettings, peekSettings, saveSettings } from '../settings.js';
import { promptProfileKey, promptProvider, readSectionPrompt, writeSectionPrompt } from '../core/prompt-profiles.js';
import { extensionPromptPlacement, PROMPT_DEPTH_MAX } from '../st/context.js';
import { cardHead, debounce, el } from './dom.js';

const SECTIONS = {
    image: {
        title: 'AI 自动出图', tag: '[image]画面描述[/image]',
        readToggle: (s) => Boolean(s.autoInjectPrompt),
        writeToggle: (s, on) => ({ ...s, autoInjectPrompt: on }),
        fallback: DEFAULT_SYSTEM_PROMPT,
    },
};

const mounted = {};
/** 换接口后调用：先把没存完的输入存进旧接口，再换成新接口那份提示词。 */
export const refreshPromptSection = (id) => mounted[id]?.refresh();
export const flushPromptSection = async (id) => mounted[id]?.flush();

async function saveToggle(section, on) {
    await saveSettings(section.writeToggle(await getSettings(), on));
    registerSystemPrompt();
}

async function savePrompt(id, provider, text) {
    await saveSettings(writeSectionPrompt(await getSettings(), provider, text));
    registerSystemPrompt();
}

/** 生图版只有 image 一个区块，id 参数保留兼容调用方。 */
export function buildPromptSection(id, settings) {
    const section = SECTIONS[id];
    const eid = (name) => `st_ai_prompt_${id}_${name}`;
    const toggle = el('input', { type: 'checkbox', id: eid('auto_inject') });
    toggle.checked = section.readToggle(settings);
    const text = el('textarea', { id: eid('text'), class: 'st_ai_textarea', rows: 8, 'aria-label': `${section.title}的系统提示词` });
    const which = el('p', { class: 'st_ai_speech_hint', id: eid('provider_note') });
    const providerLabel = (s) => {
        const p = promptProvider(s);
        const opt = document.querySelector(`#st_gpt_image_provider option[value="${CSS.escape(p)}"]`);
        const key = promptProfileKey(s);
        const wf = key.startsWith('comfyui@') ? `（工作流：${key.slice('comfyui@'.length)}）` : '';
        return (opt?.textContent?.trim() || p) + wf;
    };
    let pending = null;
    let timer = null;
    const flush = async () => {
        if (!pending) return;
        clearTimeout(timer);
        timer = null;
        const edit = pending;
        pending = null;
        await savePrompt(id, edit.provider, edit.text);
    };
    const refresh = () => {
        if (pending) return; // 还有没存的输入，先等 flush
        const s = peekSettings();
        text.value = readSectionPrompt(s);
        which.textContent = `当前接口：${providerLabel(s)}。提示词按接口分开保存，ComfyUI 还按工作流分开；换接口或工作流会换成它自己的一份（没改过的沿用原来的提示词）。`;
    };
    text.value = readSectionPrompt(settings);
    mounted[id] = { flush, refresh: async () => { await flush(); refresh(); registerSystemPrompt(); } };
    setTimeout(refresh, 0);
    text.addEventListener('input', () => {
        clearTimeout(timer);
        pending = { provider: promptProfileKey(peekSettings()), text: text.value };
        timer = setTimeout(flush, 400);
    });
    toggle.addEventListener('change', () => saveToggle(section, toggle.checked));
    const reset = el('button', {
        type: 'button', id: eid('reset'), class: 'st_ai_btn', text: '恢复默认',
        onclick: async () => {
            pending = null;
            clearTimeout(timer);
            text.value = section.fallback;
            await savePrompt(id, promptProfileKey(peekSettings()), section.fallback);
        },
    });

    // 注入位置
    const where = el('select', { id: eid('position'), class: 'st_ai_select', 'aria-label': '提示词注入位置' }, [
        el('option', { value: 'chat', text: '聊天记录里（推荐）' }),
        el('option', { value: 'top', text: '系统提示词末尾' }),
    ]);
    where.value = settings.promptPosition === 'top' ? 'top' : 'chat';
    const depth = el('input', { type: 'number', id: eid('depth'), class: 'st_ai_input', min: 0, max: PROMPT_DEPTH_MAX, step: 1, 'aria-label': '注入深度' });
    depth.value = String(extensionPromptPlacement({ position: 'chat', depth: settings.promptDepth ?? 1 }).depth);
    const syncDepth = () => { depth.disabled = where.value === 'top'; };
    syncDepth();
    const savePlacement = async () => {
        syncDepth();
        const current = await getSettings();
        await saveSettings({ ...current, promptPosition: where.value, promptDepth: extensionPromptPlacement({ position: 'chat', depth: depth.value }).depth });
        registerSystemPrompt();
    };
    where.addEventListener('change', savePlacement);
    depth.addEventListener('change', savePlacement);

    return el('section', { class: 'st_ai_card st_ai_prompt_section', dataset: { section: id, tone: 'lemon' } }, [
        cardHead('fa-robot', section.title, '注入系统提示词，让 AI 在回复里自己写标签'),
        el('label', { class: 'st_ai_checkbox' }, [toggle, el('span', { text: `让 AI 在回复里自己写 ${section.tag} 标签（注入系统提示词）` })]),
        el('details', { class: 'st_ai_prompt_details', id: eid('details') }, [
            el('summary', { text: '编辑提示词' }),
            el('div', { class: 'st_ai_inline_row st_ai_prompt_placement' }, [
                el('span', { text: '注入位置' }), where,
                el('span', { text: '深度' }), depth,
            ]),
            el('p', { class: 'st_ai_speech_hint', text: '深度是离最后一条消息几条；AI 不写标签时把深度调小（0 = 最后）。' }),
            which,
            el('div', { class: 'st_ai_field st_ai_prompt_textarea_field' }, [text]),
            el('div', { class: 'st_ai_inline_row st_ai_prompt_actions' }, [
                section.hint ? el('p', { class: 'st_ai_speech_hint st_ai_flex_fill', text: section.hint }) : el('span', { class: 'st_ai_flex_fill' }),
                reset,
            ]),
        ]),
    ]);
}
