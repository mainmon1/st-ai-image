/** 面板标签页切换（生图 / 图库）。 */
import { qs, qsa } from './dom.js';
import { refreshGalleryFromChat } from './gallery-view.js';

/** 滑块移到选中的标签下面。面板隐藏时量不到尺寸，打开后再调一次。 */
export function syncTabIndicator() {
    const bar = qs('.st_ai_float_tabs');
    const indicator = bar?.querySelector('.st_ai_tab_indicator');
    const active = bar?.querySelector('.st_ai_tab.active');
    if (!indicator || !active || !active.offsetWidth) return;
    indicator.style.setProperty('--x', `${active.offsetLeft}px`);
    indicator.style.setProperty('--w', `${active.offsetWidth}px`);
    // 第一次定位不要从 0 滑过来；定好位的下一帧才开过渡
    if (!indicator.classList.contains('is-ready')) requestAnimationFrame(() => indicator.classList.add('is-ready'));
}

export async function activateTab(tab) {
    for (const btn of qsa('.st_ai_tab')) {
        btn.classList.toggle('active', btn.dataset.tab === tab);
        btn.setAttribute('aria-selected', String(btn.dataset.tab === tab));
    }
    for (const panel of qsa('.st_ai_tab_content')) panel.classList.toggle('active', panel.dataset.tab === tab);
    syncTabIndicator();
    if (tab === 'gallery') await refreshGalleryFromChat();
}

export function bindTabs() {
    for (const btn of qsa('.st_ai_tab')) {
        btn.addEventListener('click', () => activateTab(btn.dataset.tab));
    }
    // 字体加载完、面板尺寸变了，标签宽度会变
    const bar = qs('.st_ai_float_tabs');
    if (bar && typeof ResizeObserver === 'function') new ResizeObserver(() => syncTabIndicator()).observe(bar);
}
