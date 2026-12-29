/**
 * 哪些生图服务在当前宿主里能用。页面加载就会用到，所以不放在按需加载的 providers.js 里。
 * TauriTavern 没有酒馆的 /proxy/，不允许跨域的服务在那里用不了（Replicate 只给 localhost:*）。
 */

/** 当前是不是 TauriTavern（Windows 上来源是 http://tauri.localhost，其他平台是 tauri://localhost）。 */
export function isTauriTavern(loc = globalThis.location, win = globalThis) {
    return loc?.hostname === 'tauri.localhost' || loc?.protocol === 'tauri:' || !!win?.__TAURI_INTERNALS__ || !!win?.__TAURI__;
}

/** 只能靠酒馆 /proxy/ 的生图服务：TauriTavern 里不显示。 */
export const NEEDS_PROXY = { image: ['replicate'] };

export const UNAVAILABLE_NOTE = '（TauriTavern 里用不了）';
