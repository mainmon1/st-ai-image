/** 图库：当前聊天的图片记录 + 旧版未归属记录；图片懒加载。 */
import { log, notify } from '../core/notify.js';
import { sanitizeImageUrl } from '../core/text.js';
import { clear, el, icon, iconButton, qs, replaceContent, spinner } from './dom.js';
import { createImageActions } from './image-actions.js';
import { getHistory, getLegacyHistory } from '../gallery/chat-store.js';
import { removeMediaEntry } from '../gallery/delete.js';
import { syncChatImagesToHistory } from '../gallery/sync.js';
import { getChatIdentity } from '../st/context.js';
import { showPreview } from './preview.js';

let observer = null;
let rendering = false;
let renderPending = false;
let clearing = false;
let activeKind = 'all';

const isImageEntry = (entry) => !entry?.type || entry.type === 'image';

function lazyImage(url, prompt) {
    const img = el('img', { alt: prompt, decoding: 'async', dataset: { src: url } });
    img.addEventListener('error', () => { img.alt = '加载失败'; });
    observer?.observe(img);
    return img;
}

function galleryItem(entry, index) {
    if (!isImageEntry(entry)) return null;
    const url = sanitizeImageUrl(entry.imageUrl);
    if (!url) return null;
    const prompt = String(entry.prompt ?? '');
    const id = entry.id ?? '';
    const actions = el('div', { class: 'st_ai_gallery_actions' }, [
        ...createImageActions('gallery', { prompt, imageUrl: url, historyId: id }),
        iconButton({ iconName: 'fa-rotate', title: '重新生成', className: 'st_ai_btn st_gpt_regen', dataset: { id, prompt } }),
        iconButton({ iconName: 'fa-trash', title: '删除', className: 'st_ai_btn st_gpt_del', dataset: { id } }),
    ]);
    return el('div', { class: 'st_ai_gallery_item', dataset: { id, prompt }, style: { '--i': index } }, [
        lazyImage(url, prompt),
        prompt ? el('span', { class: 'st_ai_gallery_caption', text: prompt }) : null,
        actions,
    ]);
}

function emptyState(kind) {
    return el('div', { class: 'st_ai_image_empty' }, [
        kind === 'legacy' ? '没有旧版未归属的记录' : '暂无生成记录',
        kind === 'legacy' ? null : el('span', { class: 'st_ai_empty_hint', text: 'AI 回复里生成的图片会自动收进这里' }),
    ]);
}

export async function renderGallery() {
    const container = qs('#st_gpt_image_history_list');
    if (!container) return;
    if (rendering) { renderPending = true; return; }
    rendering = true;
    const chatId = getChatIdentity();
    const kind = activeKind;
    try {
        replaceContent(container, spinner('加载图库中...'));
        container.classList.remove('st_ai_bento');
        const raw = await (kind === 'legacy' ? getLegacyHistory() : getHistory()).catch((e) => { log.error('读取图库失败:', e); return []; });
        if (chatId !== getChatIdentity() || kind !== activeKind) { renderPending = true; return; }
        const history = raw.filter(isImageEntry);
        const count = qs('#st_gpt_gallery_count');
        if (count) count.textContent = `${kind === 'legacy' ? '旧版未归属' : '当前聊天'} · ${history.length} 张图片`;
        const badge = document.querySelector('.st_ai_gallery_filter[data-kind="all"] .st_ai_filter_count');
        if (badge && kind !== 'legacy') badge.textContent = history.length ? String(history.length) : '';
        const clearButton = qs('#st_gpt_image_clear_history');
        if (clearButton) clearButton.disabled = kind === 'legacy' || clearing;

        if (!history.length) {
            replaceContent(container, emptyState(kind));
            return;
        }

        observer?.disconnect();
        observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const img = entry.target;
                if (img.dataset.src && !img.src) img.src = img.dataset.src;
                observer.unobserve(img);
            }
        }, { rootMargin: '50px' });

        const items = history.map(galleryItem).filter(Boolean);
        clear(container);
        if (!items.length) {
            replaceContent(container, el('div', { class: 'st_ai_image_empty', text: '记录存在但无法渲染' }));
            log.warn(`图库 ${history.length} 条记录全部无法渲染`);
            return;
        }
        // 三项以上时把最新一张放大成 2×2
        container.classList.toggle('st_ai_bento', items.length >= 3);
        container.append(...items);
    } finally {
        rendering = false;
        if (renderPending) { renderPending = false; queueMicrotask(renderGallery); }
    }
}

/** 当前聊天正文有已生成图片但索引缺失时，批量补齐。 */
export async function refreshGalleryFromChat() {
    try { await syncChatImagesToHistory(); }
    catch (e) { log.error('同步聊天图片失败:', e); }
    await renderGallery();
}

/** 图库内的点击：看大图、删除、清空。重新生成由 index.js 处理（要跳到生图页）。 */
export function bindGalleryEvents() {
    const container = qs('#st_gpt_image_history_list');
    for (const filter of document.querySelectorAll('.st_ai_gallery_filter')) {
        filter.addEventListener('click', () => {
            activeKind = filter.dataset.kind || 'all';
            for (const button of document.querySelectorAll('.st_ai_gallery_filter')) button.classList.toggle('active', button === filter);
            renderGallery();
        });
    }
    container?.addEventListener('click', async (e) => {
        const del = e.target.closest?.('.st_gpt_del');
        if (del) {
            e.stopPropagation();
            if (!del.dataset.id) return;
            if (!confirm('删除这张图片及本扩展上传的服务器文件？当前聊天中的引用会移除。')) return;
            del.disabled = true;
            try {
                const { removed, fileDeleted } = await removeMediaEntry(del.dataset.id);
                if (!removed) notify.error('删除失败，请重试');
                else notify.success(fileDeleted ? '图片和服务器文件已删除' : '图库记录已删除（外部文件未删除）');
            } catch (error) { notify.error(`删除失败：${error?.message || error}`); }
            finally { del.disabled = false; }
            return;
        }
        const img = e.target.closest?.('.st_ai_gallery_item img');
        if (img) showPreview(img.src || img.dataset.src, img.closest('.st_ai_gallery_item')?.dataset.prompt || '', { from: img });
    });

    qs('#st_gpt_image_clear_history')?.addEventListener('click', async () => {
        if (activeKind === 'legacy' || clearing) return;
        if (!confirm('清空当前聊天的图库并删除本扩展上传的服务器文件？')) return;
        const button = qs('#st_gpt_image_clear_history');
        const identity = getChatIdentity();
        clearing = true;
        button.disabled = true;
        let removed = 0;
        try {
            const history = (await getHistory()).filter(isImageEntry);
            for (const item of history) {
                if (getChatIdentity() !== identity) throw new Error('聊天已切换，后续清理已停止');
                button.textContent = `清理中 ${removed + 1}/${history.length}`;
                if ((await removeMediaEntry(item.id, { expectedIdentity: identity })).removed) removed++;
            }
            notify.success(`已清理 ${removed} 张图片`);
        } catch (error) { notify.error(`已清理 ${removed} 张，后续清理失败：${error?.message || error}`); }
        finally { clearing = false; button.disabled = false; button.replaceChildren(icon('fa-trash'), ' 清空'); await renderGallery(); }
    });
}
