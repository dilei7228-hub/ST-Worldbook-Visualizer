/**
 * Worldbook Visual - SillyTavern / TauriTavern 世界书可视化书架
 * 通过宿主的第三方扩展管理安装，在扩展面板启用「可视化世界书架」。
 */

import { loadTavernHost } from './tavern-host.js';
import { createCoverLibrary, openCoverEditor } from './cover-editor.js';

let coverLibrary = null;

/* ------------------------------------------------------------------ */
/* 主题配色                                                            */
/*                                                                     */
/* 不再写死马卡龙色板：每本书的颜色由当前主题的「主色」实时推导，      */
/* 整排共用同一个色相，只用明度从浅到深分档，黑白主题则退化成纯灰阶。  */
/*                                                                     */
/* 主色只看结构性颜色（面板底色 → 聊天底色 → 正文色 → 边框），        */
/* 刻意不看 --SmartThemeQuoteColor：那是引用文字的装饰色，很多纯黑白   */
/* 主题会把它设成粉色，拿它染书脊会让整排书变粉。                      */
/* ------------------------------------------------------------------ */

/* 结构性颜色，按代表性从强到弱排列 */
const HUE_TOKENS = [
    '--SmartThemeBlurTintColor',
    '--SmartThemeChatTintColor',
    '--SmartThemeBodyColor',
    '--SmartThemeBorderColor',
];

const THEME_TOKENS = {
    body: ['--SmartThemeBodyColor'],
    tint: ['--SmartThemeBlurTintColor', '--SmartThemeChatTintColor'],
};

let probeContext = null;

/** 把任意 CSS 颜色字符串解析成 [r, g, b]，失败返回 null */
function parseCssColor(value) {
    const text = String(value || '').trim();
    if (!text) return null;
    try {
        probeContext = probeContext || document.createElement('canvas').getContext('2d');
        // 用一个哨兵值：颜色非法时 canvas 会原样保留它，就能识别出解析失败
        probeContext.fillStyle = '#010203';
        probeContext.fillStyle = text;
        const normalized = probeContext.fillStyle;
        if (typeof normalized !== 'string') return null;
        if (normalized === '#010203') return null;
        if (normalized.startsWith('#')) return parseHex(normalized);
        const match = normalized.match(/rgba?\(([^)]+)\)/);
        if (!match) return null;
        const parts = match[1].split(',').map((n) => Number.parseFloat(n));
        if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
        return [parts[0], parts[1], parts[2]];
    } catch {
        return null;
    }
}

function themeColor(names, fallback) {
    const roots = [document.documentElement, document.body].filter(Boolean);
    for (const node of roots) {
        const style = getComputedStyle(node);
        for (const name of names) {
            const rgb = parseCssColor(style.getPropertyValue(name));
            if (rgb) return rgb;
        }
    }
    return fallback;
}

/** 取出颜色字符串里的 alpha，取不到按 1 算 */
function alphaOf(value) {
    const match = String(value || '').match(/rgba?\([^)]*?,\s*([0-9.]+)\s*\)/);
    if (!match) return 1;
    const alpha = Number.parseFloat(match[1]);
    return Number.isNaN(alpha) ? 1 : alpha;
}

/**
 * 主题主色：按代表性从强到弱扫一遍结构性颜色，取第一个「看得出颜色」的。
 * 全都很灰就说明这是黑白主题，直接返回中性灰，交给 buildPalette 走灰阶。
 */
function themeMainColor() {
    const roots = [document.documentElement, document.body].filter(Boolean);
    for (const node of roots) {
        const style = getComputedStyle(node);
        for (const name of HUE_TOKENS) {
            const raw = style.getPropertyValue(name);
            const rgb = parseCssColor(raw);
            if (!rgb) continue;
            if (alphaOf(raw) < 0.2) continue; // 全透明的底色代表不了主题
            if (chromaOf(rgb) >= 0.035) return rgb;
        }
    }
    return [190, 190, 190];
}

/** 色度：max-min。比 HSL 饱和度可靠 —— 近白/近黑的 HSL 饱和度会虚高，
 *  比如 #fcfaf7 这种米白算出来有 45%，但看上去就是白的。 */
function chromaOf([r, g, b]) {
    return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

function rgbToHsl([r, g, b]) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
    return [h * 360, s, l];
}

function hslToHex([h, s, l]) {
    const hue = ((h % 360) + 360) % 360;
    const sat = clamp(s, 0, 1);
    const light = clamp(l, 0, 1);
    const c = (1 - Math.abs(2 * light - 1)) * sat;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = light - c / 2;
    const table = [
        [c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x],
    ];
    const [r, g, b] = table[Math.floor(hue / 60) % 6];
    return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

/**
 * 由主题主色生成一组书脊配色。
 *
 * 只有一条色相，区分全靠明度：从最浅到最深等距取 8 档，像同一本书的不同印次。
 * - 主题是黑白灰时，色相本身没有意义（纯白的 HSL 色相恒为 0，硬做偏移会跑出
 *   粉/橙/蓝这些杂色），所以直接走中性灰阶，一点颜色都不掺。
 * - 主题有主色时只借用它的色相，饱和度由主题自身的色度决定，上限 0.3。
 * - 明度范围跟着背景走：深色主题整体压暗但保底 0.30，浅色主题整体提亮但封顶 0.88，
 *   两端都留出和背景的对比，最深/最浅的书不会糊进背景。
 */
const RAMP_STEPS = 8;

function buildPalette(mainRgb, bgRgb) {
    const [hue] = rgbToHsl(mainRgb);
    const bgLight = rgbToHsl(bgRgb)[2];
    const dark = bgLight < 0.5;
    // 主题本身有多彩，书脊就跟着有多彩；黑白主题色度为 0，直接走灰阶
    const chroma = chromaOf(mainRgb);
    const neutral = chroma < 0.035;
    const usedSat = neutral ? 0 : clamp(chroma * 3, 0.05, 0.3);
    // 两端都往中间收一点：最浅的书不会糊进浅色面板，最深的书也不会糊进深色面板
    const top = dark ? 0.85 : 0.85;
    const bottom = dark ? 0.29 : 0.33;

    return Array.from({ length: RAMP_STEPS }, (_, index) => {
        const t = index / (RAMP_STEPS - 1);
        const light = top + (bottom - top) * t;
        const base = hslToHex([hue, usedSat, light]);
        // 书脊底部的收边：比主色再深一点，同一色相
        const deep = hslToHex([hue, usedSat, clamp(light - 0.09, 0.06, 0.94)]);
        // 书脊文字：浅脊压深字、深脊提亮字，保证每档都读得清
        const ink = light > 0.6
            ? hslToHex([hue, Math.min(usedSat, 0.18), 0.14])
            : hslToHex([hue, Math.min(usedSat, 0.1), 0.96]);
        return { base, deep, ink };
    });
}

let paletteCache = { key: '', list: null };

function themePalette() {
    const main = themeMainColor();
    const bg = themeColor(THEME_TOKENS.tint, null) || themeColor(THEME_TOKENS.body, [235, 235, 235]);
    const key = `${main.join(',')}|${bg.join(',')}`;
    if (paletteCache.key !== key || !paletteCache.list) {
        paletteCache = { key, list: buildPalette(main, bg) };
    }
    return paletteCache.list;
}

/**
 * 黑白主题下，主题自带的引用色往往还是彩色的（比如粉色）。
 * 这时候把插件自己的强调色也收成中性，避免书架是灰的、按钮却是粉的。
 */
function applyAccent() {
    const neutral = chromaOf(themeMainColor()) < 0.035;
    for (const node of [root, portal]) {
        if (!node) continue;
        if (neutral) node.style.setProperty('--wbv-accent', 'var(--wbv-ink)');
        else node.style.removeProperty('--wbv-accent');
    }
}

const BOOK_SVG = `\x3csvg class="wbv-book-model" viewBox="0 0 150 210" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"\x3e
\x3crect width="150" height="210" rx="4" fill="#ffffff"/\x3e
\x3crect width="16" height="210" fill="#000000" opacity="0.13"/\x3e
\x3crect x="15" y="0" width="3" height="210" fill="#000000" opacity="0.28"/\x3e
\x3crect x="130" y="0" width="20" height="210" fill="#000000" opacity="0.09"/\x3e
\x3crect x="0.5" y="0.5" width="149" height="209" rx="4" fill="none" stroke="#000000" stroke-opacity="0.35"/\x3e
\x3c/svg\x3e`;

const STITCH_SVG = `\x3csvg class="wbv-book-decoration" viewBox="0 0 160 200" preserveAspectRatio="none" aria-hidden="true"\x3e
    \x3cpath d="M12 0v200 M0 24h12 M0 75h12 M0 125h12 M0 176h12" fill="none" stroke="#efddba" stroke-width="2.5"/\x3e
    \x3cpath d="M12 24h.1 M12 75h.1 M12 125h.1 M12 176h.1" fill="none" stroke="#8c7159" stroke-width="5" stroke-linecap="round"/\x3e
\x3c/svg\x3e`;

/* 实体书模：SVG 只画纸边和外轮廓，按各款外框比例缩放。 */
const SOLID_BOOK_FRAMES = {
    // 档案夹感：硬挺的错层夹边及右上方露出的索引签。
    archive: (paint) => `
        <path fill="var(--wbv-solid-deep)" d="M7 9h70l7 7h10q2 0 2 3v10l4 4v16l-4 4v76l-4 5H5q-3 0-3-3V14q0-5 5-5Z"/>
        <path fill="${paint('board')}" stroke="var(--wbv-solid-deep)" stroke-width=".65" d="M7 7h70l7 7h10q2 0 2 3v11l3 4v15l-4 5v75l-4 5H5q-3 0-3-3V12q0-5 5-5Z"/>
        <path fill="var(--wbv-solid-page)" stroke="var(--wbv-solid-seam)" stroke-width=".55" d="M11 12h81v17h4l3 4v13l-3 4h-3v77l-3 3H11Z"/>
        <path d="M95 37h2m-2 4h2M6 15v111m6 4h76" fill="none" stroke="var(--wbv-solid-shell-light)" stroke-width=".85"/>`,
    // 魔法书：加厚书壳、露出纸层，护角和侧扣都在贴图区域外。
    magic: (paint) => `
        <path fill="var(--wbv-solid-deep)" d="M7 5h83l9 7v115l-5 8H7q-5 0-5-5V12q0-7 5-7Z"/>
        <path fill="${paint('pages')}" stroke="var(--wbv-solid-seam)" stroke-width=".6" d="M12 11h82l3 4v110l-4 6H11Z"/>
        <path fill="${paint('board')}" stroke="var(--wbv-solid-deep)" stroke-width=".75" d="M7 4h83q5 0 5 5v115l-5 5H7q-5 0-5-5V10q0-6 5-6Z"/>
        <path fill="${paint('roll')}" d="M7 5h6v123H7q-4 0-4-5V10q0-5 4-5Z"/>
        <path fill="${paint('metal')}" stroke="var(--wbv-solid-seam)" stroke-width=".55" d="M2 23V10q0-6 5-6h17v3H12q-7 0-7 7v9ZM78 4h12q5 0 5 5v12h-3v-8q0-6-5-6h-9ZM2 111h3v9q0 6 5 6h13v3H7q-5 0-5-5Zm93 0v13l-5 5H77v-3h11l4-4v-11ZM94 64h2l4 6-4 6h-2Z"/>
        <path d="M13 132h78" stroke="var(--wbv-solid-page-hi)" stroke-width=".55"/>`,
    // 病历感：顶部金属夹扣和短分类签，不在纸面印文字。
    medical: (paint) => `
        <rect x="3" y="8" width="95" height="127" rx="6" fill="var(--wbv-solid-deep)"/>
        <rect x="2" y="7" width="94" height="125" rx="6" fill="${paint('board')}" stroke="var(--wbv-solid-deep)" stroke-width=".65"/>
        <path fill="${paint('pages')}" d="M9 11h85v114l-3 4H9Z"/>
        <path fill="var(--wbv-solid-shell-light)" stroke="var(--wbv-solid-seam)" stroke-width=".55" d="M93 35h4l3 3v11l-3 3h-4Z"/>
        <path fill="var(--wbv-solid-page)" stroke="var(--wbv-solid-seam)" stroke-width=".55" d="M93 55h3l3 2v8l-3 2h-3Z"/>
        <path fill="${paint('metal')}" stroke="var(--wbv-solid-seam)" stroke-width=".65" d="M34 13V8q0-4 5-4h5l4-3h10l4 3h5q5 0 5 4v5Z"/>
        <path d="M37 10h32" stroke="var(--wbv-solid-page-hi)" stroke-width=".75"/>
        <circle cx="53" cy="4.8" r="1.25" fill="var(--wbv-solid-deep)"/>`,
    // 剧本夹：左边三枚装订钉，右边和底部露出稿纸细层。
    script: (paint) => `
        <path fill="var(--wbv-solid-deep)" d="M4 7h88l7 7v113l-5 7H4q-3 0-3-3V10q0-3 3-3Z"/>
        <path fill="${paint('board')}" stroke="var(--wbv-solid-seam)" stroke-width=".65" d="M4 5h87l7 7v113l-5 7H4q-3 0-3-3V8q0-3 3-3Z"/>
        <path fill="${paint('pages')}" stroke="var(--wbv-solid-seam)" stroke-width=".55" d="M12 10h79l5 4v22h3v14h-3v30h3v13h-3v32l-4 4H12Z"/>
        <path fill="${paint('roll')}" stroke="var(--wbv-solid-seam)" stroke-width=".55" d="M2 7h11v122H2Z"/>
        ${[37, 70, 103].map((y) => `
            <circle cx="7.5" cy="${y + 0.7}" r="3.2" fill="var(--wbv-solid-deep)"/>
            <circle cx="7.5" cy="${y}" r="2.8" fill="${paint('metal')}" stroke="var(--wbv-solid-seam)" stroke-width=".5"/>
            <path d="M6 ${y}h3" stroke="var(--wbv-solid-seam)" stroke-width=".5"/>`).join('')}`,
};

const BOOK_MODELS = [
    { id: 'classic', name: '经典默认', width: 5, height: 7, description: '原来的玻璃书架书模，保留经典书脊和柔和阴影。', decoration: BOOK_SVG },
    { id: 'paperback', name: '窄版平装', width: 9, height: 16, description: '竖长的封面、细书脊和薄纸边。' },
    { id: 'hardcover', name: '立体精装', width: 3, height: 4, description: '硬封面略微凸起，右侧露出有厚度的书页。' },
    { id: 'cloth', name: '布面藏书', width: 2, height: 3, description: '织纹书脊搭配细金边，像收藏版书籍。' },
    { id: 'stitched', name: '露线古籍', width: 4, height: 5, description: '纸质书衣，左侧露出四孔装订线。', decoration: STITCH_SVG },
    // width/height 是实际贴图与裁切比例；inset 是正面外框的上、右、下、左留边百分比。
    { id: 'archive', name: '档案夹感', width: 3, height: 4, description: '宽些的硬卡纸夹，右上露出索引签和错层夹边。', solid: { inset: [7, 8, 8, 7], scale: 1.01 } },
    { id: 'magic', name: '魔法书', width: 7, height: 10, description: '修长厚实的硬书壳，外侧有纸层、护角与侧扣。', solid: { inset: [5, 8, 10, 11], scale: 1.09 } },
    { id: 'medical', name: '病历感', width: 4, height: 5, description: '较宽的病历夹，顶部有夹扣、右侧有分类签。', solid: { inset: [10, 7, 8, 6], scale: 1.04 } },
    { id: 'script', name: '剧本夹', width: 8, height: 11, description: '长版稿夹，左边三枚装订钉，右边露出稿纸层。', solid: { inset: [6, 8, 10, 11], scale: 1.06 } },
];

const KEYS = {
    colors: 'wbv1:colors',
    palettes: 'wbv1:color-palettes',
    spines: 'wbv1:spines',
    covers: 'wbv1:covers',
    groups: 'wbv1:groups',
    entryGroups: 'wbv1:entry-groups',
    bookOrder: 'wbv1:book-order',
    shelfOrder: 'wbv1:shelf-order',
    recentEdits: 'wbv1:recent-edits',
    heatStats: 'wbv1:chat-book-usage',
    bookModelOverrides: 'wbv1:book-model-overrides',
    settings: 'wbv1:settings',
};

const DEFAULT_SHELF_BOOKS = 8;
const RECENT_BOOK_LIMIT = 5;
const SHELF_GROUPS = new Map([
    ['recent', '最近编辑'], ['global', '全局书'], ['enabled', '已开启'],
    ['disabled', '未开启'], ['character', '角色书'], ['chat', '聊天书'],
]);

const state = {
    books: [],
    bindings: new Map(),
    hasChat: false,
    hasCharacter: false,
    chatOnly: false,
    groupKind: null,
    shelfGroup: null,
    selected: null,
    selectedData: null,
    selectedLoading: false,
    gridOpenedBook: null,
    mode: 'shelf',
    shelfBooksPerLayer: DEFAULT_SHELF_BOOKS,
    shelfCapacity: null,
    bookModel: 'classic',
    bookModelOverrides: Object.create(null),
    bookOrder: [],
    pinnedBooks: [],
    recentEdits: new Map(),
    sorting: false,
    shelfEditEffect: 'click',
    sortMode: null,
    sortSource: null,
    orderDirty: false,
    page: 0,
    lastSlice: null,
    query: '',
    colors: {},
    palettes: [],
    spines: {},
    covers: {},
    characterCardCovers: false,
    characterCardCoverSkipCovered: false,
    groups: {},
    entryGroups: {},
    activeGroup: null,
    showGroups: false,
    originalSettings: false,
    pendingRename: null,
    reader: {
        open: false,
        name: null,
        data: null,
        query: '',
        group: null,
        loading: false,
        batchMode: null,
        session: 0,
        batchUids: new Set(),
        openUids: [],
        advancedUids: new Set(),
        drafts: new Map(),
        tokenUids: new Set(),
    },
};

let adapter = null;
let root = null;
let scope = null;
let ui = null;
let stopBindingWatch = null;
let stopCharacterCleanupWatch = null;
let stopRecentEditWatch = null;
let stopHeatWatch = null;
let initInFlight = null;
let lifecycle = 0;

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[char]));
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function debounce(fn, wait = 120) {
    let timer = null;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), wait);
    };
}

function hashString(str) {
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return Math.abs(hash);
}

function readJson(key, fallback) {
    try {
        const raw = globalThis.localStorage.getItem(key);
        if (!raw) return fallback;
        const data = JSON.parse(raw);
        return data && typeof data === 'object' ? data : fallback;
    } catch {
        return fallback;
    }
}

function writeJson(key, value) {
    try {
        globalThis.localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch (error) {
        console.warn('[WBV] 本地存储写入失败', error);
        return false;
    }
}

function readSetting(key, fallback) {
    const data = readJson(KEYS.settings, {});
    return Object.hasOwn(data, key) ? data[key] : fallback;
}

function writeSetting(key, value) {
    const data = readJson(KEYS.settings, {});
    data[key] = value;
    return writeJson(KEYS.settings, data);
}

function parseHex(hex) {
    const text = String(hex || '').replace('#', '');
    if (text.length === 3) {
        return [
            parseInt(text[0] + text[0], 16),
            parseInt(text[1] + text[1], 16),
            parseInt(text[2] + text[2], 16),
        ];
    }
    if (text.length !== 6) return [220, 220, 220];
    return [
        parseInt(text.slice(0, 2), 16),
        parseInt(text.slice(2, 4), 16),
        parseInt(text.slice(4, 6), 16),
    ];
}

function toHex([r, g, b]) {
    const value = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
    return `#${value(r)}${value(g)}${value(b)}`;
}

function normalizeHexColor(value) {
    const text = String(value || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(text)) {
        return `#${[...text].map((char) => char + char).join('').toLowerCase()}`;
    }
    if (/^[0-9a-f]{6}$/i.test(text)) return `#${text.toLowerCase()}`;
    return null;
}

function shade(hex, amount) {
    const [r, g, b] = parseHex(hex);
    const target = amount < 0 ? 0 : 255;
    const ratio = Math.abs(amount) / 100;
    return toHex([
        r + (target - r) * ratio,
        g + (target - g) * ratio,
        b + (target - b) * ratio,
    ]);
}

function pastelize(rgb) {
    const [r, g, b] = rgb;
    const mix = (channel) => channel * 0.34 + 255 * 0.66;
    return toHex([mix(r), mix(g), mix(b)]);
}

/** HEX → HSV（h: 0-360，s/v: 0-1），供取色弹窗的饱和度/明度滑条使用 */
function hexToHsv(hex) {
    const [r, g, b] = parseHex(hex).map((channel) => channel / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    let h = 0;
    if (delta) {
        if (max === r) h = ((g - b) / delta + (g < b ? 6 : 0)) / 6;
        else if (max === g) h = ((b - r) / delta + 2) / 6;
        else h = ((r - g) / delta + 4) / 6;
    }
    return [h * 360, max ? delta / max : 0, max];
}

function hsvToHex(h, s, v) {
    const hue = ((h % 360) + 360) % 360;
    const sat = clamp(s, 0, 1);
    const val = clamp(v, 0, 1);
    const c = val * sat;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = val - c;
    const table = [
        [c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x],
    ];
    const [r, g, b] = table[Math.floor(hue / 60) % 6];
    return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

/* ------------------------------------------------------------------ */
/* 入口                                                                */
/* ------------------------------------------------------------------ */

export async function init() {
    if (initInFlight) return initInFlight;
    if (root) return;
    const generation = ++lifecycle;
    const pending = start(generation);
    initInFlight = pending;
    try {
        await pending;
    } finally {
        if (initInFlight === pending) initInFlight = null;
    }
}

async function start(generation) {
    if (globalThis.__WBV_PREVIEW__) {
        const preview = globalThis.__WBV_PREVIEW__;
        await mount({
            host: preview.host,
            scope: preview.scope || preview.host,
            insertBefore: preview.insertBefore || null,
            adapter: preview.adapter,
            preview: true,
        });
        return;
    }

    try {
        const tavern = await loadTavernHost();
        if (generation !== lifecycle) return;
        const tavernAdapter = createTavernAdapter(tavern);

        const host = document.getElementById('wi-holder');
        const worldInfoScope = document.getElementById('WorldInfo');
        if (!host || !worldInfoScope) {
            console.warn('[WBV] 未找到世界书面板，扩展不会启动');
            return;
        }

        const insertBefore = document.getElementById('wiTopBlock');
        await mount({ host, scope: worldInfoScope, insertBefore, adapter: tavernAdapter, preview: false });
    } catch (error) {
        if (generation !== lifecycle) return;
        console.error('[WBV] 初始化失败', error);
        onDisable();
    }
}

export function onDisable() {
    ++lifecycle;
    initInFlight = null;
    state.originalSettings = true;
    state.reader.session++;
    state.reader.open = false;
    stopRecentEditWatch?.();
    stopRecentEditWatch = null;
    stopHeatWatch?.();
    stopHeatWatch = null;
    heatStatsCache = null;
    releaseShelfInterface();
    coverLibrary?.close();
    coverLibrary = null;
    root = null;
    scope = null;
    ui = null;
    adapter = null;
}

async function mount({ host, scope: scopeElement, insertBefore, adapter: nextAdapter, preview }) {
    adapter = nextAdapter;
    state.bindings = new Map();
    characterBookSnapshot = new Map();
    cancelCardCoverScan();
    cardCoverMap = new Map();
    state.characterCardCovers = readSetting('characterCardCovers', false) === true;
    state.characterCardCoverSkipCovered = readSetting('characterCardCoverSkipCovered', false) === true;
    state.hasChat = false;
    state.hasCharacter = false;
    state.chatOnly = false;
    state.groupKind = null;
    state.shelfGroup = null;
    state.activeGroup = null;
    state.showGroups = false;
    state.query = '';
    state.page = 0;
    state.reader.open = false;
    state.originalSettings = Boolean(readSetting('originalMode', false));
    scope = scopeElement;
    ui = { host, insertBefore, preview };

    state.mode = readSetting('mode', 'shelf') === 'grid' ? 'grid' : 'shelf';
    const savedShelfBooks = readSetting('shelfBooksPerLayer', DEFAULT_SHELF_BOOKS);
    state.shelfBooksPerLayer = Number.isSafeInteger(savedShelfBooks) && savedShelfBooks > 0
        ? savedShelfBooks : DEFAULT_SHELF_BOOKS;
    state.shelfCapacity = null;
    clearBookSelection();
    const savedBookModel = readSetting('bookModel', 'classic');
    state.bookModel = bookModelOf(savedBookModel).id;
    // 已移除的书模（卷轴、邮件、地图）回到经典默认；单本的失效选择由 refreshBooks 清理。
    if (savedBookModel !== state.bookModel) writeSetting('bookModel', state.bookModel);
    state.bookModelOverrides = Object.assign(Object.create(null), readJson(KEYS.bookModelOverrides, {}));
    const legacyOrder = readJson(KEYS.bookOrder, []);
    const shelfOrder = readJson(KEYS.shelfOrder, {});
    state.bookOrder = validBookNames(shelfOrder.order ?? legacyOrder);
    state.pinnedBooks = validBookNames(shelfOrder.pinned);
    state.recentEdits = new Map(Object.entries(readJson(recentEditsKey(), {}))
        .filter(([, time]) => Number.isSafeInteger(time) && time > 0));
    stopRecentEditWatch = adapter.onRecentEdit?.(recordBookEdit) ?? null;
    // 插件启用即记录；关书架或切换到原版面板都不会停止统计。
    stopHeatWatch = adapter.onHeatUsage?.(recordHeatUsage) ?? null;
    state.pendingRename = null;
    state.sorting = false;
    state.shelfEditEffect = readSetting('shelfEditEffect', 'click') === 'drag' ? 'drag' : 'click';
    state.sortMode = null;
    clearSortSelection();
    state.orderDirty = false;
    state.gridOpenedBook = null;
    state.colors = readJson(KEYS.colors, {});
    const savedPalettes = readJson(KEYS.palettes, []);
    state.palettes = Array.isArray(savedPalettes)
        ? [...new Set(savedPalettes.map(normalizeHexColor).filter(Boolean))]
        : [];
    state.spines = readJson(KEYS.spines, {});
    state.covers = readJson(KEYS.covers, {});
    state.groups = Object.assign(Object.create(null), Object.fromEntries(
        Object.entries(readJson(KEYS.groups, {})).map(([name, members]) => [name, validBookNames(members)])));
    state.entryGroups = loadEntryGroups();

    root = document.createElement('div');
    root.id = 'wbv-root';
    root.innerHTML = shellHtml();

    cacheRefs();
    wireEvents();
    const library = coverLibrary = createCoverLibrary(adapter.getAccountHandle?.());
    // 新封面库出错时，原有书架和旧封面仍可使用。
    void library.load().then(() => {
        if (coverLibrary !== library || !shelfIsActive()) return;
        updateCardCoverSettings();
        renderShelf();
        if (state.reader.open) renderReaderHead();
    }).catch((error) => console.warn('[WBV] 无法加载本地自制封面', error));
    // 刷新后若记住的是原版，从一开始就不挂书架，也不监听原版控件。
    if (state.originalSettings) mountBackToShelfButton();
    else {
        claimShelfInterface();
        await refreshBooks({ loadSelected: true });
    }
}

function watchShelf() {
    const session = shelfSession;
    const ifShelf = (callback) => (...args) => {
        if (session === shelfSession && shelfIsActive()) return callback(...args);
    };
    adapter.onBooksChanged?.(debounce(ifShelf(() => refreshBooks()), 160));
    stopBindingWatch = adapter.onBindingsChanged?.(ifShelf(refreshBindingStatus)) ?? null;
    stopCharacterCleanupWatch = adapter.onCharacterDeleted?.(ifShelf(queueCharacterBookCleanup)) ?? null;
    adapter.onTokenizerChanged?.(ifShelf(resetBookMetrics));
    adapter.onBookUpdated?.(ifShelf((name, data) => {
        if (!name) {
            refreshBooks();
            return;
        }
        // 新增、策略切换和批量更改先确认落盘，再更新可视化目录。
        if (creatingEntries.has(name) || readerChanges.has(name) || otherReaderWrites.has(name)) return;
        if (data?.entries) {
            // 宿主原版编辑器可能就地修改同一个对象；不要仅凭对象引用跳过更新。
            bookTokenMetrics.delete(name);
            rememberBookMetrics(name, data);
        } else bookTokenMetrics.delete(name);
        if (state.selected === name) {
            state.selectedData = data || state.selectedData;
        }
        if (state.reader.open && state.reader.name === name) {
            state.reader.data = data || state.reader.data;
            // 重绘会先快照再灌回未保存的输入，可以放心重绘
            renderTocList();
            renderReaderHead();
        }
        renderShelf();
    }));
    adapter.onDrawerOpen?.(ifShelf(() => {
        if (!state.reader.open) {
            clearBookSelection();
            renderTop();
            renderShelf();
        }
        return refreshBooks();
    }));
    // 主题换了 -> 重算书架和书模预览共用的封面色。
    adapter.onThemeChanged?.(ifShelf(() => {
        paletteCache = { key: '', list: null }; // 主题换了，色板必须重算
        applyAccent();
        renderShelf();
        if (state.reader.open) renderReaderHead();
        portal?.querySelectorAll('.wbv-modal-model, .wbv-modal-heat, .wbv-modal-cover')
            .forEach((dialog) => dialog.dispatchEvent(new Event('wbv-theme-changed')));
    }));
}

let releaseDrawerLock = null;
let stopShelfCapacityWatch = null;
let shelfSession = 0;

function shelfIsActive() {
    return Boolean(root?.isConnected && !state.originalSettings);
}

function claimShelfInterface() {
    const { host, insertBefore, preview } = ui;
    removeBackToShelfButton();
    if (insertBefore?.parentElement === host) host.insertBefore(root, insertBefore);
    else host.appendChild(root);
    scope.classList.add('wbv-active');
    if (!preview) releaseDrawerLock = lockWorldDrawer(scope);
    paletteCache = { key: '', list: null };
    applyAccent();
    mountShelfSettings();
    renderToolbar();
    watchShelf();
}

function releaseShelfInterface() {
    finishShelfDrag();
    cancelShelfSortMotion();
    shelfSession++;
    removeShelfSettings?.();
    removeShelfSettings = null;
    stopShelfCapacityWatch?.();
    bookTokenMetrics.clear();
    savedTextTokens.clear();
    clearBookSelection();
    cancelChatBookSearch();
    cancelShelfChatBooks();
    cancelCardCoverScan();
    scope?.classList.remove('wbv-active', 'wbv-reading');
    root?.remove();
    removeBackToShelfButton();
    for (const cleanup of [releaseDrawerLock, stopBindingWatch, stopCharacterCleanupWatch, () => adapter?.dispose?.(), dismissPanelDialog]) {
        try {
            cleanup?.();
        } catch (error) {
            console.warn('[WBV] 释放书架界面失败', error);
        }
    }
    releaseDrawerLock = null;
    stopBindingWatch = null;
    stopCharacterCleanupWatch = null;
    dismissPanelDialog = null;
    clearTimeout(toastTimer);
    portal?.remove();
    portal = null;
    document.getElementById('wbv-solid-paints')?.remove();
}

/** 关闭面板所在的抽屉，等效于点一下顶栏的世界书开关。 */
function closePanel() {
    finishShelfDrag({ redraw: true });
    if (typeof releaseDrawerLock?.close === 'function') {
        releaseDrawerLock.close();
        return;
    }
    // 锁未建立（如预览环境）时退回原生开关
    document.getElementById('WIDrawerIcon')?.closest('.drawer-toggle')?.click();
}

function lockWorldDrawer(drawer) {
    const icon = document.getElementById('WIDrawerIcon');
    const toggle = icon?.closest('.drawer-toggle');
    if (!drawer || !toggle) return null;
    const wasPinned = drawer.classList.contains('pinnedOpen');
    const iconWasPinned = icon.classList.contains('drawerPinnedOpen');
    const pin = drawer.querySelector('#WI_panel_pin');
    const wasChecked = pin?.checked;
    let open = drawer.classList.contains('openDrawer');
    let manualClose = false;
    let closeTimer;
    drawer.classList.add('wbv-keep-open', 'pinnedOpen');
    icon.classList.add('drawerPinnedOpen');

    const onToggle = (event) => {
        // Esc 和原版快捷操作也会模拟点击图标，只有实际点击顶栏允许关闭。
        if (!event.isTrusted || !drawer.classList.contains('openDrawer')) return;
        manualClose = true;
        clearTimeout(closeTimer);
        closeTimer = setTimeout(() => { manualClose = false; }, 0);
    };
    toggle.addEventListener('click', onToggle, true);
    const observer = new MutationObserver(() => {
        const nextOpen = drawer.classList.contains('openDrawer');
        if (open && !nextOpen && !manualClose) {
            drawer.classList.remove('closedDrawer');
            drawer.classList.add('openDrawer');
            icon.classList.remove('closedIcon');
            icon.classList.add('openIcon');
        } else {
            open = nextOpen;
            if (!open) {
                finishShelfDrag({ redraw: true });
                cancelShelfSortMotion();
                manualClose = false;
            }
        }
        if (!drawer.classList.contains('pinnedOpen')) drawer.classList.add('pinnedOpen');
        if (!icon.classList.contains('drawerPinnedOpen')) icon.classList.add('drawerPinnedOpen');
    });
    observer.observe(drawer, { attributes: true, attributeFilter: ['class'] });

    const release = () => {
        observer.disconnect();
        clearTimeout(closeTimer);
        toggle.removeEventListener('click', onToggle, true);
        drawer.classList.remove('wbv-keep-open');
        // 宿主可能在扩展启用之后才读入用户的锁定设置。
        // 不写复选框；若宿主更新过它，以宿主当前值为准。
        const nativePinChanged = pin && pin.checked !== wasChecked;
        drawer.classList.toggle('pinnedOpen', nativePinChanged ? pin.checked : wasPinned);
        icon.classList.toggle('drawerPinnedOpen', nativePinChanged ? pin.checked : iconWasPinned);
    };
    // 面板右上角的退出按钮：等效于真实点击顶栏开关。
    // 程序触发的点击不是 trusted 事件，onToggle 不会放行，这里直接标记手动关闭。
    release.close = () => {
        if (!drawer.classList.contains('openDrawer')) return;
        manualClose = true;
        clearTimeout(closeTimer);
        closeTimer = setTimeout(() => { manualClose = false; }, 0);
        toggle.click();
    };
    return release;
}

const SHELF_PROMPTS = [
    ['askCharacterCleanup', '删除角色后询问是否一起删除绑定的世界书', '关闭后，书架不会代你删除世界书。'],
    ['askImportPreview', '导入前询问是否预览', '预览可查看条目标题、关键词、正文和启用状态。'],
    ['compareDuplicateImport', '同名世界书检测与对比', '关闭后不做差异分析，仍保留原版覆盖确认。'],
];
let removeShelfSettings = null;

function shelfPromptEnabled(key) {
    return readSetting(key, true) !== false;
}

function importShelfPosition() {
    return readSetting('importShelfPosition', 'end') === 'start' ? 'start' : 'end';
}

function mountShelfSettings() {
    const control = document.createElement('aside');
    control.id = 'wbv-shelf-settings';
    control.innerHTML = `
        <button type="button" class="wbv-heat-button" aria-label="使用热度统计" title="使用热度统计" aria-haspopup="dialog">
            <span class="wbv-heat-icon" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <button type="button" class="wbv-settings-button" aria-label="书架设置" title="书架设置"
            aria-controls="wbv-settings-panel" aria-expanded="false">
            <svg class="wbv-gear" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
                <path d="M10 2.75h4l.45 2.55c.68.24 1.31.6 1.88 1.04l2.4-.9 2 3.46-1.97 1.65a7 7 0 0 1 0 2.9l1.97 1.65-2 3.46-2.4-.9c-.57.44-1.2.8-1.88 1.04L14 21.25h-4l-.45-2.55a7 7 0 0 1-1.88-1.04l-2.4.9-2-3.46 1.97-1.65a7 7 0 0 1 0-2.9L3.27 8.9l2-3.46 2.4.9c.57-.44 1.2-.8 1.88-1.04L10 2.75Z"/>
                <circle cx="12" cy="12" r="3"/>
            </svg>
        </button>
        <section id="wbv-settings-panel" class="wbv-settings-panel" aria-label="书架设置" hidden>
            <strong>书架设置</strong>
            <fieldset><legend>封面识别</legend>
                <button type="button" class="wbv-card-cover-toggle" role="switch" aria-checked="${state.characterCardCovers ? 'true' : 'false'}">
                    <span class="wbv-card-cover-track" aria-hidden="true"><i></i></span>
                    <span class="wbv-card-cover-text"><b>封面识别</b><small>识别所有角色书和聊天书，把封面换成对应角色的卡图；关闭后恢复原封面。多角色共用的书保持不变。</small></span>
                    <span class="wbv-card-cover-state" aria-hidden="true"></span>
                </button>
                <label class="wbv-card-cover-skip">
                    <input type="checkbox" data-role="card-cover-skip" ${state.characterCardCoverSkipCovered ? 'checked' : ''} ${state.characterCardCovers ? '' : 'disabled'}>
                    <span>不覆盖已有封面的书<small>旧封面图和封面编辑器设计的书保留原封面，只给没有封面的角色书／聊天书换卡图。</small></span>
                </label>
                <div class="wbv-card-cover-foot">
                    <span class="wbv-card-cover-status" data-role="card-cover-status" role="status" aria-live="polite"></span>
                    <button type="button" class="wbv-card-cover-refresh" data-action="refresh-card-covers" title="重新扫描所有角色的聊天记录">重新识别</button>
                </div>
            </fieldset>
            <fieldset><legend>弹窗管理</legend>
                ${SHELF_PROMPTS.map(([key, label, hint]) => `<label class="wbv-setting-row">
                    <input type="checkbox" data-setting="${key}" ${shelfPromptEnabled(key) ? 'checked' : ''}>
                    <span>${label}<small>${hint}</small></span></label>`).join('')}
            </fieldset>
            <fieldset><legend>新导入的书放在</legend>
                <div class="wbv-import-position">
                    ${[['start', '书架开头'], ['end', '书架结尾']].map(([value, label]) => `<label>
                        <input type="radio" name="wbv-import-position" data-setting="importShelfPosition" value="${value}"
                            ${importShelfPosition() === value ? 'checked' : ''}> ${label}</label>`).join('')}
                </div>
                <small>只移动新导入的书；同名合并不改变原书位置。</small>
            </fieldset>
        </section>`;
    // 统计与齿轮共享抽屉右上角的定位，不随书架卡片移动。
    const drawer = scope;
    const needsAnchor = getComputedStyle(drawer).position === 'static';
    if (needsAnchor) drawer.classList.add('wbv-settings-anchor');
    drawer.append(control);
    const heatButton = control.querySelector('.wbv-heat-button');
    const button = control.querySelector('.wbv-settings-button');
    const panel = control.querySelector('section');
    const cardToggle = control.querySelector('.wbv-card-cover-toggle');
    const cardRefresh = control.querySelector('.wbv-card-cover-refresh');
    const cardSkip = control.querySelector('[data-role="card-cover-skip"]');
    cardCoverUi = {
        toggle: cardToggle,
        state: cardToggle.querySelector('.wbv-card-cover-state'),
        status: control.querySelector('[data-role="card-cover-status"]'),
        refresh: cardRefresh,
        skip: cardSkip,
    };
    cardToggle.addEventListener('click', () => setCardCoversEnabled(!state.characterCardCovers));
    cardSkip.addEventListener('change', () => setCardCoverSkipCovered(cardSkip.checked));
    cardRefresh.addEventListener('click', () => {
        if (!state.characterCardCovers) {
            toast('请先打开「封面识别」');
            return;
        }
        queueCardCoverScan(true);
    });
    updateCardCoverSettings();
    const syncWidth = () => {
        if (drawer.clientWidth > 0) {
            const right = Number.parseFloat(getComputedStyle(control).right) || 0;
            control.style.setProperty('--wbv-settings-width', `${Math.max(0, drawer.clientWidth - right - 12)}px`);
        }
    };
    const setOpen = (open) => {
        if (open) syncWidth();
        panel.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
    };
    heatButton.addEventListener('click', () => {
        setOpen(false);
        heatButton.focus({ preventScroll: true });
        showHeatStats();
    });
    button.addEventListener('click', () => setOpen(panel.hidden));
    panel.addEventListener('change', ({ target }) => {
        const key = target.dataset.setting;
        if (!key) return;
        const position = key === 'importShelfPosition';
        if (position && !target.checked) return;
        if (!writeSetting(key, position ? target.value : target.checked)) {
            if (position) {
                for (const radio of panel.querySelectorAll('[type="radio"]')) radio.checked = radio.value === importShelfPosition();
            } else target.checked = shelfPromptEnabled(key);
            toast('设置未保存，请检查浏览器存储后重试');
        }
    });
    const onOutside = (event) => {
        if (!control.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
        if (event.key !== 'Escape' || panel.hidden || dismissPanelDialog) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        button.focus({ preventScroll: true });
    };
    const onResize = () => { if (!panel.hidden) syncWidth(); };
    document.addEventListener('pointerdown', onOutside, true);
    drawer.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    removeShelfSettings = () => {
        document.removeEventListener('pointerdown', onOutside, true);
        drawer.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', onResize);
        if (needsAnchor) drawer.classList.remove('wbv-settings-anchor');
        if (cardCoverUi?.toggle === cardToggle) cardCoverUi = null;
        control.remove();
    };
}

function shellHtml() {
    return `
<button class="wbv-close" type="button" data-act="close-panel" title="收起面板" aria-label="收起面板">×</button>
<div class="wbv-hero">
    <div class="wbv-nav">
        <button class="wbv-round" type="button" data-act="prev" aria-label="上一本">‹</button>
        <div class="wbv-title-block">
            <div class="wbv-bookname" data-role="bookname">还没有世界书</div>
            <div class="wbv-status-row" role="group" aria-label="所选世界书的绑定状态">
                <button class="wbv-status off" type="button" data-act="toggle-global" data-role="status-global" aria-pressed="false">
                    <span class="wbv-dot" aria-hidden="true"></span><span>全局书</span>
                </button>
                <button class="wbv-status off" type="button" data-act="toggle-character" data-role="status-character" aria-pressed="false" disabled>
                    <span class="wbv-dot" aria-hidden="true"></span><span>角色书</span>
                </button>
                <button class="wbv-status off" type="button" data-act="toggle-chat" data-role="status-chat" aria-pressed="false" disabled>
                    <span class="wbv-dot" aria-hidden="true"></span><span>聊天书</span>
                </button>
            </div>
        </div>
        <button class="wbv-round" type="button" data-act="next" aria-label="下一本">›</button>
    </div>

    <div class="wbv-search">
        \x3csvg class="wbv-search-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"\x3e
            \x3ccircle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.6"/\x3e
            \x3cpath d="M16 16l4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/\x3e
        \x3c/svg\x3e
        <input type="search" data-role="shelf-search" placeholder="搜索世界书或角色名" aria-label="搜索世界书或角色名" autocomplete="off">
        <button class="wbv-search-clear" type="button" data-act="clear-search" aria-label="清空搜索">×</button>
    </div>

    <div class="wbv-toolbar">
        <button class="wbv-chip" type="button" data-act="create">＋ 创建</button>
        <button class="wbv-chip" type="button" data-act="import">导入</button>
        <button class="wbv-chip" type="button" data-act="export">导出</button>
        <button class="wbv-chip" type="button" data-act="mode" data-role="mode-btn">网格</button>
        <button class="wbv-chip" type="button" data-act="original" data-role="original-btn">原版</button>
        <button class="wbv-chip" type="button" data-act="book-model" aria-haspopup="dialog">全局书模</button>
        <button class="wbv-chip" type="button" data-act="view-groups" aria-controls="wbv-group-strip" aria-expanded="false">查看分组</button>
        <button class="wbv-chip wbv-chat-filter" type="button" data-act="chat-books" data-role="chat-filter" aria-pressed="false" title="请先打开一个聊天" disabled>本窗口世界书</button>
        <button class="wbv-chip" type="button" data-act="sort" aria-pressed="false" aria-describedby="wbv-sort-hint">编辑排序</button>
    </div>
    <div class="wbv-sort-tools" data-role="sort-tools" hidden>
        <div class="wbv-sort-actions" role="group" aria-label="排序方式">
            <button class="wbv-chip" type="button" data-act="shelf-edit-settings" aria-haspopup="dialog">书架编辑设置</button>
            <button class="wbv-chip" type="button" data-act="sort-mode" data-mode="swap" aria-pressed="false">书籍对换</button>
            <button class="wbv-chip" type="button" data-act="sort-mode" data-mode="after" aria-pressed="false">插书后</button>
            <button class="wbv-chip" type="button" data-act="sort-mode" data-mode="before" aria-pressed="false">插书前</button>
            <button class="wbv-chip" type="button" data-act="sort-mode" data-mode="pin" aria-pressed="false">置顶</button>
            <button class="wbv-chip" type="button" data-act="shelf-book-count" aria-haspopup="dialog" hidden>每层书量</button>
        </div>
        <div id="wbv-sort-hint" role="status" aria-live="polite" tabindex="-1"></div>
        <div class="wbv-sort-actions" data-role="sort-selection" hidden>
            <button class="wbv-chip" type="button" data-act="sort-clear">取消选择</button>
        </div>
    </div>

    <div class="wbv-group-strip" id="wbv-group-strip" data-role="group-strip" role="group" aria-label="世界书筛选"></div>

    <div class="wbv-shelf-head">
        <span class="wbv-shelf-label" data-role="shelf-label" aria-live="polite">书架</span>
        <div class="wbv-pager" role="group" aria-label="书架翻层">
            <button class="wbv-page-arrow" type="button" data-act="page-prev" aria-label="上一层" disabled>‹</button>
            <span class="wbv-page-prefix" data-role="page-prefix" aria-hidden="true">第</span>
            <input type="text" inputmode="numeric" enterkeyhint="go" autocomplete="off" data-role="page-number" value="1" aria-label="层码" maxlength="12">
            <span class="wbv-page-count" data-role="page-count" aria-label="共 1 层">/ 1 层</span>
            <button class="wbv-page-go" type="button" data-act="page-jump">跳转</button>
            <button class="wbv-page-arrow" type="button" data-act="page-next" aria-label="下一层" disabled>›</button>
        </div>
    </div>

    <div data-role="shelf-zone">
        <div data-role="shelf-content"></div>
        <div data-role="shelf-detail"></div>
    </div>
</div>

<div class="wbv-reader">
    <div class="wbv-reader-head">
        <button class="wbv-reader-back" type="button" data-act="back">‹ 书架</button>
        <div class="wbv-reader-book">
            <span class="wbv-reader-mini" data-role="reader-mini" aria-hidden="true"></span>
            <div class="wbv-reader-name" data-role="reader-name"><span data-role="reader-title">目录</span><small data-role="reader-meta"></small></div>
        </div>
        <button class="wbv-reader-refresh" type="button" data-act="reader-refresh" title="刷新目录">↻</button>
    </div>
    <div class="wbv-openbook" data-role="openbook">
        <div class="wbv-toc-head">
            <span class="wbv-toc-title">目录</span>
            <div class="wbv-toc-tools" role="group" aria-label="目录工具">
                <button class="wbv-batch-toggle wbv-favorite-toggle" type="button" data-mode="favorite" data-act="batch-toggle" aria-expanded="false" aria-controls="wbv-toc-groups wbv-batch-tools" disabled><span class="wbv-favorite-star" aria-hidden="true"></span>收藏</button>
                <button class="wbv-batch-toggle" type="button" data-mode="select" data-act="batch-toggle" aria-expanded="false" aria-controls="wbv-batch-tools" disabled>批量选择</button>
                <button class="wbv-batch-toggle" type="button" data-mode="replace" data-act="batch-toggle" aria-expanded="false" aria-controls="wbv-replace-tools" disabled>替换</button>
                <button class="wbv-batch-toggle" type="button" data-mode="copy" data-act="batch-toggle" aria-expanded="false" aria-controls="wbv-batch-tools wbv-copy-tools" disabled>迁移</button>
            </div>
        </div>
        <input class="wbv-toc-search" type="search" data-role="toc-search" placeholder="搜索主条目，快速跳转" autocomplete="off">
        <div id="wbv-toc-groups" class="wbv-toc-groups" data-role="toc-groups"></div>
        <div id="wbv-batch-tools" class="wbv-batch-tools" data-role="batch-tools" hidden>
            <div class="wbv-batch-selection">
                <label><input type="checkbox" data-role="batch-all"> 全选当前结果</label>
                <span data-role="batch-count" aria-live="polite"></span>
            </div>
            <div class="wbv-batch-actions" data-role="batch-actions" aria-label="批量操作" role="group">
                <button type="button" data-act="batch-apply" data-change="enable">启用</button>
                <button type="button" data-act="batch-apply" data-change="disable">禁用</button>
                <button type="button" data-act="batch-apply" data-change="blue">🔵 设为蓝灯</button>
                <button type="button" data-act="batch-apply" data-change="green">🟢 设为绿灯</button>
            </div>
            <div class="wbv-batch-actions wbv-favorite-actions" data-role="favorite-actions" hidden>
                <select data-role="favorite-target" aria-label="收藏文件夹"></select>
                <select data-role="favorite-entry" aria-label="要复制的收藏条目" disabled></select>
                <button type="button" data-role="favorite-save" data-act="favorite-save" title="将目录勾选项收藏到所选文件夹" disabled>收藏所选</button>
                <button type="button" data-role="favorite-insert" data-act="favorite-insert" title="将下拉框选中的收藏条目复制到当前世界书" disabled>复制至世界书</button>
            </div>
        </div>
        <div id="wbv-replace-tools" class="wbv-batch-tools" data-role="replace-tools" hidden>
            <div class="wbv-replace-fields">
                <label class="wbv-ef"><span>查找正文</span><textarea data-role="replace-find" rows="2" placeholder="查找的文字"></textarea></label>
                <label class="wbv-ef"><span>替换为</span><textarea data-role="replace-value" rows="2" placeholder="留空即删除"></textarea></label>
            </div>
            <div class="wbv-batch-options">
                <label><input type="checkbox" data-role="replace-titles"> 包含条目名称</label>
                <span>范围：整本书（含未开启的条目），区分大小写</span>
            </div>
            <div class="wbv-batch-actions">
                <button type="button" data-role="replace-apply" data-act="replace-apply">全部替换</button>
                <button type="button" data-role="replace-count" data-act="replace-count">统计命中率</button>
                <span class="wbv-batch-result" data-role="replace-result" role="status"></span>
            </div>
        </div>
        <div id="wbv-copy-tools" class="wbv-batch-tools wbv-copy-tools" data-role="copy-tools" hidden>
            <label class="wbv-ef"><span>目标世界书</span><select data-role="copy-target"></select></label>
            <div class="wbv-batch-actions">
                <button type="button" data-role="copy-apply" data-act="copy-apply">复制到目标世界书</button>
                <button type="button" data-role="move-apply" data-act="move-apply">移动到目标世界书</button>
                <span class="wbv-batch-result" data-role="copy-hint">保留原顺序</span>
            </div>
        </div>
        <div data-role="toc-list"></div>
        <p class="wbv-page-hint">点击条目就地展开编辑，改完点卡片上的「保存」</p>
        <button class="wbv-page-jump" type="button" data-act="new-entry">＋ 添加新条目</button>
        <button class="wbv-page-jump" type="button" data-act="manage-entry-groups" aria-haspopup="dialog">管理分组</button>
    </div>
</div>

<input type="file" accept="image/*" data-role="cover-file" hidden>
<input type="file" accept=".json,.png" data-role="import-file" hidden>
`;
}

const refs = {};

function cacheRefs() {
    const get = (role) => root.querySelector(`[data-role="${role}"]`);
    refs.bookname = get('bookname');
    refs.statusGlobal = get('status-global');
    refs.statusCharacter = get('status-character');
    refs.statusChat = get('status-chat');
    refs.shelfSearch = get('shelf-search');
    refs.shelfLabel = get('shelf-label');
    refs.shelfZone = get('shelf-zone');
    refs.shelfContent = get('shelf-content');
    refs.shelfDetail = get('shelf-detail');
    refs.shelfContentKey = null;
    refs.shelfDetailKey = null;
    refs.sortButton = root.querySelector('[data-act="sort"]');
    refs.sortTools = get('sort-tools');
    refs.sortHint = root.querySelector('#wbv-sort-hint');
    refs.shelfBookCount = refs.sortTools.querySelector('[data-act="shelf-book-count"]');
    refs.sortModeButtons = refs.sortTools.querySelectorAll('[data-act="sort-mode"]');
    refs.sortSelection = get('sort-selection');
    refs.pageNumber = get('page-number');
    refs.pageCount = get('page-count');
    refs.pagePrev = root.querySelector('[data-act="page-prev"]');
    refs.pageNext = root.querySelector('[data-act="page-next"]');
    refs.importFile = get('import-file');
    refs.groupStrip = get('group-strip');
    refs.modeBtn = get('mode-btn');
    refs.chatFilter = get('chat-filter');
    refs.readerMini = get('reader-mini');
    refs.readerName = get('reader-name');
    refs.readerTitle = get('reader-title');
    refs.readerMeta = get('reader-meta');
    refs.openbook = get('openbook');
    refs.batchToggles = root.querySelectorAll('[data-act="batch-toggle"]');
    refs.batchTools = get('batch-tools');
    refs.batchAll = get('batch-all');
    refs.batchCount = get('batch-count');
    refs.batchActions = get('batch-actions');
    refs.batchButtons = refs.batchActions.querySelectorAll('button');
    for (const role of ['replace-tools', 'replace-find', 'replace-value', 'replace-titles', 'replace-apply', 'replace-count', 'replace-result', 'copy-tools', 'copy-target', 'copy-apply', 'move-apply', 'copy-hint', 'favorite-actions', 'favorite-target', 'favorite-entry', 'favorite-save', 'favorite-insert']) {
        const key = role.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        refs[key] = get(role);
    }
    refs.tocSearch = get('toc-search');
    refs.tocGroups = get('toc-groups');
    refs.tocList = get('toc-list');
    refs.coverFile = get('cover-file');
}

function wireEvents() {
    wireShelfSwipe(refs.shelfContent);
    refs.shelfContent.addEventListener('pointerdown', startShelfDrag);
    refs.shelfContent.addEventListener('contextmenu', (event) => {
        if (shelfDragEnabled() && event.target.closest('[data-book]')) event.preventDefault();
    });
    refs.shelfContent.addEventListener('dragstart', (event) => {
        if (shelfDragEnabled()) event.preventDefault();
    });
    root.addEventListener('click', onRootClick);
    root.addEventListener('input', onRootInput);
    root.addEventListener('change', onRootChange);
    root.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target === refs.pageNumber && !event.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            if (!dismissPanelDialog) jumpToShelfPage();
            return;
        }
        if (event.key === 'Enter' && event.target === refs.shelfSearch && !state.sorting) {
            event.preventDefault();
            const first = currentList()[0];
            if (first) selectBook(first.name);
        }
    });
}

/* ------------------------------------------------------------------ */
/* 数据与配色                                                          */
/* ------------------------------------------------------------------ */

function ensureColors() {
    let changed = false;
    for (const book of state.books) {
        if (!state.colors[book.name]) {
            state.colors[book.name] = { locked: false };
            changed = true;
        }
    }
    if (changed && !writeJson(KEYS.colors, state.colors)) {
        toast('配色保存失败，可能是浏览器存储已满');
    }
}

/**
 * 一本书的档位：按它在当前这一层的排位，把 8 档明度从浅到深铺满整排，
 * 于是同一层里的书一定深浅不同，且从左到右自然过渡。
 */
function rampIndexFor(name, slice) {
    const steps = themePalette().length;
    const list = slice || state.lastSlice || currentList();
    const pos = list.findIndex((book) => book.name === name);
    if (pos < 0) return hashString(name) % steps;
    if (list.length <= 1) return 0;
    return Math.round((pos / (list.length - 1)) * (steps - 1));
}

function paletteOf(name, slice) {
    const list = themePalette();
    return list[rampIndexFor(name, slice)] || list[0];
}

function spineColor(name, slice) {
    if (Object.hasOwn(state.spines, name)) return state.spines[name];
    return paletteOf(name, slice).base;
}

function spineDeep(name, slice) {
    if (Object.hasOwn(state.spines, name)) return shade(state.spines[name], -12);
    return paletteOf(name, slice).deep;
}

function customCoverColor(name) {
    const color = Object.hasOwn(state.colors, name) ? state.colors[name]?.coverColor : null;
    return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : null;
}

function coverColor(name, slice) {
    return customCoverColor(name) || paletteOf(name, slice).base;
}

function bookModelOf(id) {
    return BOOK_MODELS.find((model) => model.id === id) || BOOK_MODELS[0];
}

function independentBookModel(name) {
    return BOOK_MODELS.find((model) => model.id === state.bookModelOverrides[name]);
}

function effectiveBookModel(name) {
    return independentBookModel(name) || bookModelOf(state.bookModel);
}

function saveBookModelOverride(name, modelId) {
    const next = { __proto__: null, ...state.bookModelOverrides };
    if (modelId == null) delete next[name];
    else next[name] = modelId;
    if (!writeJson(KEYS.bookModelOverrides, next)) return false;
    state.bookModelOverrides = next;
    return true;
}

function bookFrameShape(model) {
    const ratio = model.width / model.height;
    if (!model.solid) return ratio;
    const [top, right, bottom, left] = model.solid.inset;
    // 外框给造型留边，但贴图区必须和裁切器标示的宽高比完全相同。
    return ratio * (100 - top - bottom) / (100 - left - right);
}

function solidBookFrameHtml(model, color) {
    const prefix = ensureSolidBookPaints(color);
    const paint = (part) => `url(#${prefix}-${part})`;
    return `<svg class="wbv-solid-frame" viewBox="0 0 100 140" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
        ${SOLID_BOOK_FRAMES[model.id](paint)}
    </svg>`;
}

// SVG 渐变不会从引用者继承颜色：以旧书模已有的封面色分组，每种色值只定义一次。
function ensureSolidBookPaints(color) {
    const prefix = `wbv-solid-paint-${color.slice(1)}`;
    if (document.getElementById(prefix)) return prefix;
    let svg = document.getElementById('wbv-solid-paints');
    if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.id = 'wbv-solid-paints';
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.setAttribute('width', '0');
        svg.setAttribute('height', '0');
        svg.style.position = 'absolute';
        svg.style.pointerEvents = 'none';
        document.body.appendChild(svg);
    }
    const defs = document.createElementNS(svg.namespaceURI, 'defs');
    defs.id = prefix;
    defs.style.setProperty('--wbv-c', color);
    defs.innerHTML = `
        <linearGradient id="${prefix}-board" x2="100%" y2="100%">
            <stop stop-color="var(--wbv-solid-shell-light)"/>
            <stop offset=".28" stop-color="var(--wbv-solid-shell)"/>
            <stop offset=".78" stop-color="var(--wbv-solid-shell)"/>
            <stop offset="1" stop-color="var(--wbv-solid-seam)"/>
        </linearGradient>
        <linearGradient id="${prefix}-roll">
            <stop stop-color="var(--wbv-solid-deep)"/>
            <stop offset=".18" stop-color="var(--wbv-solid-shell-light)"/>
            <stop offset=".46" stop-color="var(--wbv-solid-shell)"/>
            <stop offset=".85" stop-color="var(--wbv-solid-seam)"/>
            <stop offset="1" stop-color="var(--wbv-solid-deep)"/>
        </linearGradient>
        <linearGradient id="${prefix}-metal" x2="12%" y2="100%">
            <stop stop-color="var(--wbv-solid-page-hi)"/>
            <stop offset=".43" stop-color="var(--wbv-solid-page)"/>
            <stop offset=".50" stop-color="var(--wbv-solid-metal)"/>
            <stop offset="1" stop-color="var(--wbv-solid-page-shadow)"/>
        </linearGradient>
        <pattern id="${prefix}-pages" width="4" height="2.8" patternUnits="userSpaceOnUse">
            <path fill="var(--wbv-solid-page)" d="M0 0h4v2.8H0Z"/>
            <path d="M0 .4h4" stroke="var(--wbv-solid-page-shadow)" stroke-width=".8"/>
            <path d="M0 1.35h4" stroke="var(--wbv-solid-page-hi)" stroke-width=".55"/>
        </pattern>`;
    svg.appendChild(defs);
    return prefix;
}

function bookFaceHtml(model, { className = '', color, cover, tint, edited = false, designModel, cardCover = false } = {}) {
    // 新款不在用户图片上叠色；原有五款保留原本的自定义封面颜色行为。
    const coverTint = tint && !model.solid && !edited ? `linear-gradient(${tint}66, ${tint}66), ` : '';
    const image = cover ? `${coverTint}url('${cover}')` : '';
    const shape = bookFrameShape(model);
    const ratio = model.solid ? shape : `${model.width} / ${model.height}`;
    const faceColor = color || (model.solid ? themePalette()[0].base : '');
    const solidStyle = model.solid ? `--wbv-solid-inset:${model.solid.inset.map((n) => `${n}%`).join(' ')};--wbv-solid-scale:${model.solid.scale};` : '';
    const style = `--wbv-book-ratio:${ratio};--wbv-book-shape:${shape};${solidStyle}${faceColor ? `--wbv-c:${faceColor};` : ''}${image ? `--wbv-cover:${image};` : ''}`;
    const frame = model.solid ? solidBookFrameHtml(model, faceColor) : '';
    return `<span class="wbv-book-front ${className}${model.solid ? ' wbv-book-solid' : ''}" data-book-model="${model.id}"${model.solid && (cover || edited) ? ' data-has-cover' : ''}${edited ? ' data-edited-cover' : ''}${edited && designModel === model.id ? ' data-cover-fits' : ''}${cardCover ? ' data-card-cover' : ''} style="${esc(style)}" aria-hidden="true">
        ${frame}<span class="wbv-book-cover">${model.decoration || ''}</span>
    </span>`;
}

function hasBookCover(name) {
    return Boolean(coverOf(name));
}

function cardCoverActive(name, card = cardCoverMap.get(name)) {
    if (!state.characterCardCovers || !card?.url) return false;
    // 勾选「不覆盖已有封面的书」后，旧封面图和封面编辑器设计都保留。
    if (state.characterCardCoverSkipCovered && hasBookCover(name)) return false;
    return true;
}

function bookCoverOptions(name, slice) {
    // 封面识别开启时，角色书/聊天书优先显示角色卡图；关闭后回到原来的封面。
    const card = cardCoverActive(name) ? cardCoverMap.get(name) : null;
    if (card?.url) return { color: coverColor(name, slice), cover: card.url, cardCover: true };
    return { color: coverColor(name, slice), cover: coverOf(name), tint: customCoverColor(name),
        edited: Boolean(coverLibrary?.preview(name)), designModel: coverLibrary?.modelOf(name) };
}

function pruneGroups() {
    const names = new Set(state.books.map((book) => book.name));
    const next = { __proto__: null, ...state.groups };
    let changed = false;
    for (const [group, members] of Object.entries(state.groups)) {
        const list = Array.isArray(members) ? members.filter((name) => names.has(name)) : [];
        if (!Array.isArray(members) || list.length !== members.length) {
            next[group] = list;
            changed = true;
        }
    }
    // 空分组也是有效分组，只能在「管理分组」里显式删除。
    if (changed && writeJson(KEYS.groups, next)) state.groups = next;
}

function loadEntryGroups() {
    const books = Object.create(null);
    for (const [name, stored] of Object.entries(readJson(KEYS.entryGroups, {}))) {
        if (!stored || typeof stored !== 'object') continue;
        // 兼容旧版 uid → 分组名称；新格式每本书有独立的分组列表和归组关系。
        const current = Array.isArray(stored.groups) && stored.members && typeof stored.members === 'object';
        const groups = new Set(current ? stored.groups.filter((group) => typeof group === 'string' && group) : []);
        const members = Object.create(null);
        for (const [uid, raw] of Object.entries(current ? stored.members : stored)) {
            const labels = [...new Set((Array.isArray(raw) ? raw : [raw]).filter((group) => typeof group === 'string' && group))];
            if (!labels.length) continue;
            members[uid] = labels;
            for (const group of labels) groups.add(group);
        }
        books[name] = { groups: [...groups], members };
    }
    return books;
}

function entryGroupsOf(name) {
    return state.entryGroups[name] ?? { groups: [], members: Object.create(null) };
}

function saveEntryGroups(name, groups, members) {
    const next = { __proto__: null, ...state.entryGroups, [name]: { groups, members } };
    if (!writeJson(KEYS.entryGroups, next)) return false;
    state.entryGroups = next;
    return true;
}

function saveBookGroups(next) {
    if (!writeJson(KEYS.groups, next)) return false;
    state.groups = next;
    if (state.activeGroup && !Object.hasOwn(next, state.activeGroup)) {
        state.activeGroup = null;
        state.page = 0;
    }
    renderGroups();
    renderShelfSelection();
    return true;
}

function validBookNames(value) {
    return Array.isArray(value) ? [...new Set(value.filter((name) => typeof name === 'string' && name))] : [];
}

function saveShelfOrder() {
    return writeJson(KEYS.shelfOrder, { order: state.bookOrder, pinned: state.pinnedBooks });
}

// 新口径只保存书名和发送消息计数；不读写旧的条目触发记录。
let heatStatsCache = null;

function heatStatsLocal() {
    const key = `${KEYS.heatStats}:${adapter?.getAccountHandle?.() || 'default-user'}`;
    // 刷新读取，让同一账号其他标签页上已落盘的计数可见。若存储失败，保留本页记录。
    if (heatStatsCache?.key !== key || !heatStatsCache.unsaved) {
        heatStatsCache = { key, books: Object.assign(Object.create(null), readJson(key, {})), unsaved: false };
    }
    return heatStatsCache;
}

function heatCount(value) {
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function saveHeatStats(stats) {
    stats.unsaved = !writeJson(stats.key, stats.books);
}

function recordHeatUsage(usedBooks) {
    if (!usedBooks.size) return;
    const stats = heatStatsLocal();
    for (const name of usedBooks) {
        stats.books[name] = heatCount(stats.books[name]) + 1;
    }
    saveHeatStats(stats);
}

function renameHeatBook(oldName, newName) {
    const stats = heatStatsLocal();
    if (!Object.hasOwn(stats.books, oldName)) return;
    stats.books[newName] = heatCount(stats.books[oldName]) + heatCount(stats.books[newName]);
    delete stats.books[oldName];
    saveHeatStats(stats);
}

function forgetHeatBook(name) {
    const stats = heatStatsLocal();
    if (!Object.hasOwn(stats.books, name)) return;
    delete stats.books[name];
    saveHeatStats(stats);
}

function recentEditsKey() {
    return `${KEYS.recentEdits}:${adapter?.getAccountHandle?.() || 'default-user'}`;
}

function saveRecentEdits() {
    return writeJson(recentEditsKey(), Object.fromEntries(state.recentEdits));
}

function recordBookEdit(name, time = Date.now()) {
    if (!adapter || !name || time < (state.recentEdits.get(name) ?? 0)) return;
    state.recentEdits.set(name, time);
    if (!saveRecentEdits() && shelfIsActive()) toast('最近编辑记录未能保存');
    if (shelfIsActive() && state.groupKind === 'shelf') {
        renderGroups();
        if (state.shelfGroup === 'recent') renderShelfSelection();
    }
}

function recentBooks() {
    return state.books.filter(({ name }) => state.recentEdits.has(name))
        .sort((a, b) => state.recentEdits.get(b.name) - state.recentEdits.get(a.name))
        .slice(0, RECENT_BOOK_LIMIT);
}

function renameVisuals(oldName, newName) {
    if (!oldName || !newName || oldName === newName) return;
    const move = (map) => {
        if (map && Object.hasOwn(map, oldName)) {
            map[newName] = map[oldName];
            delete map[oldName];
        }
    };
    move(state.colors);
    move(state.spines);
    move(state.covers);
    move(state.entryGroups);
    if (Object.hasOwn(state.bookModelOverrides, oldName)) {
        move(state.bookModelOverrides);
        if (!writeJson(KEYS.bookModelOverrides, state.bookModelOverrides)) toast('重命名后未能保存独立书模设置');
    }
    for (const group of Object.keys(state.groups)) {
        const list = state.groups[group] || [];
        state.groups[group] = list.map((name) => (name === oldName ? newName : name));
    }
    writeJson(KEYS.colors, state.colors);
    writeJson(KEYS.spines, state.spines);
    writeJson(KEYS.covers, state.covers);
    writeJson(KEYS.entryGroups, state.entryGroups);
    writeJson(KEYS.groups, state.groups);
    const renameIn = (names) => names.filter((name) => name !== newName).map((name) => name === oldName ? newName : name);
    if (state.bookOrder.includes(oldName) || state.pinnedBooks.includes(oldName)) {
        if (state.bookOrder.includes(oldName)) state.bookOrder = renameIn(state.bookOrder);
        if (state.pinnedBooks.includes(oldName)) state.pinnedBooks = renameIn(state.pinnedBooks);
        if (!state.orderDirty && !saveShelfOrder()) toast('重命名后未能保存书架顺序');
    }
    renameHeatBook(oldName, newName);
    relinkFavoriteOrigins(oldName, { renameTo: newName });
    if (state.recentEdits.has(oldName)) {
        state.recentEdits.set(newName, Math.max(state.recentEdits.get(newName) ?? 0, state.recentEdits.get(oldName)));
        state.recentEdits.delete(oldName);
        saveRecentEdits();
    }
}

function bindingsFor(name) {
    return state.bindings.get(name) ?? {
        name,
        // 兼容旧版预览适配器。正式环境只读取原版的独立绑定字段。
        global: Boolean(ui?.preview && state.books.find((book) => book.name === name)?.enabled),
        characters: [],
        currentCharacter: false,
        chatName: '',
    };
}

function usageIsOn(binding) {
    return binding.global || binding.currentCharacter || Boolean(binding.chatName);
}

function describeBindings(binding) {
    const modes = [];
    if (binding.global) modes.push('全局书');
    if (binding.characters.some((character) => character.roleBook)) modes.push('角色书');
    const linked = new Map(binding.characters.map((entry) => [entry.avatar ?? entry.name, { ...entry }]));
    for (const [avatar, character] of chatBookSearch?.books?.get(binding.name) ?? []) {
        if (linked.has(avatar)) linked.get(avatar).chatBook = true;
        else linked.set(avatar, { name: character.name, chatBook: true });
    }
    if (binding.chatName || [...linked.values()].some((character) => character.chatBook)) modes.push('聊天书');
    const characters = [...linked.values()].map(({ name, roleBook, chatBook }) => {
        const types = [];
        if (roleBook) types.push('角色书');
        if (chatBook) types.push('聊天书');
        return `${name}（${types.join('、')}）`;
    });
    return {
        modes: modes.join('、') || '未绑定',
        characters: characters.length ? `绑定角色：${characters.join('、')}` : '',
        chat: binding.chatName ? `当前聊天：${binding.chatName}` : '',
    };
}

function readBindingState() {
    if (adapter.getBindings) state.bindings = adapter.getBindings();
    state.hasChat = Boolean(adapter.hasCurrentChat?.());
    state.hasCharacter = Boolean(adapter.hasCurrentCharacter?.());
    if (state.chatOnly && !state.hasChat) {
        state.chatOnly = false;
        state.page = 0;
    }
    snapshotCharacterBooks();
    rebuildCardCoverMap();
}

function refreshBindingStatus({ toggleChatFilter = false, refreshHistory = false } = {}) {
    if (!shelfIsActive()) return;
    const wasChatOnly = state.chatOnly;
    readBindingState();
    if (toggleChatFilter && state.hasChat) {
        state.chatOnly = !state.chatOnly;
        state.page = 0;
    }
    queueChatBookSearch(refreshHistory);
    if (state.groupKind === 'shelf') queueShelfChatBooks(refreshHistory);
    if (wasChatOnly !== state.chatOnly) clearSortSelection();
    renderToolbar();
    renderGroups();
    renderShelfSelection();
    if (state.reader.open) renderReaderHead();
}

function legacyCoverOf(name) {
    return Object.hasOwn(state.covers, name) ? state.covers[name] : '';
}

function coverOf(name) {
    return coverLibrary?.has(name) ? coverLibrary.preview(name) : legacyCoverOf(name);
}

/* ------------------------------------------------------------------ */
/* 封面识别：角色书 / 聊天书封面显示角色卡图                            */
/* ------------------------------------------------------------------ */

// 扫描到的聊天书归属：书名 -> (角色头像 -> 角色信息)。
let cardCoverScan = null;
// 可换卡图的书：书名 -> { avatar, name, url }。多角色共用的书不在此表中。
let cardCoverMap = new Map();
let cardCoverUi = null;

function cardCoverImageUrl(avatar) {
    if (!avatar) return '';
    const url = adapter?.getCharacterImageUrl?.(avatar);
    return url || `/characters/${encodeURIComponent(avatar)}`;
}

function rebuildCardCoverMap() {
    const owners = new Map();
    const addOwner = (bookName, avatar, name, kind) => {
        if (!bookName || !avatar) return;
        if (!owners.has(bookName)) owners.set(bookName, new Map());
        const entry = owners.get(bookName).get(avatar) ?? { avatar, name: name || avatar, roleBook: false, chatBook: false };
        if (kind === 'roleBook') entry.roleBook = true;
        if (kind === 'chatBook') entry.chatBook = true;
        if (name) entry.name = name;
        owners.get(bookName).set(avatar, entry);
    };
    for (const [bookName, binding] of state.bindings) {
        for (const character of binding.characters ?? []) {
            if (!character?.avatar) continue;
            if (character.roleBook) addOwner(bookName, character.avatar, character.name, 'roleBook');
            if (character.chatBook) addOwner(bookName, character.avatar, character.name, 'chatBook');
        }
    }
    for (const [bookName, targets] of cardCoverScan?.books ?? []) {
        for (const [avatar, target] of targets) addOwner(bookName, avatar, target?.name, 'chatBook');
    }
    const books = new Set(state.books.map((book) => book.name));
    const next = new Map();
    for (const [bookName, characters] of owners) {
        if (!books.has(bookName)) continue;
        // 多个角色共用的书无法对应唯一角色，保留原封面。
        if (characters.size !== 1) continue;
        const [entry] = characters.values();
        next.set(bookName, { ...entry, url: cardCoverImageUrl(entry.avatar) });
    }
    cardCoverMap = next;
    updateCardCoverSettings();
}

function cardCoverStats() {
    const stats = { applied: 0, role: 0, chat: 0, skipped: 0 };
    for (const [bookName, entry] of cardCoverMap) {
        if (!entry.url) continue;
        if (state.characterCardCoverSkipCovered && hasBookCover(bookName)) {
            stats.skipped++;
            continue;
        }
        stats.applied++;
        if (entry.roleBook) stats.role++;
        if (entry.chatBook) stats.chat++;
    }
    return stats;
}

function cardCoverStatusText() {
    if (!state.characterCardCovers) return '关闭时，每本书保持原来的封面。';
    if (cardCoverScan?.loading) return '正在识别所有角色书和聊天书…';
    const stats = cardCoverStats();
    const suffix = cardCoverScan?.failed ? '；部分聊天未能读取' : '';
    const kept = stats.skipped ? `；${stats.skipped} 本已有封面，保留原样` : '';
    if (!stats.applied && !stats.skipped) return `没有找到可换封面的角色书或聊天书${suffix}`;
    if (!stats.applied) return `可换封面的书都有原有封面，已保留${suffix}`;
    return `已换封面 ${stats.applied} 本（角色书 ${stats.role} 本、聊天书 ${stats.chat} 本）${kept}${suffix}`;
}

function updateCardCoverSettings() {
    if (!cardCoverUi) return;
    const enabled = state.characterCardCovers === true;
    const loading = enabled && Boolean(cardCoverScan?.loading);
    cardCoverUi.toggle.setAttribute('aria-checked', String(enabled));
    cardCoverUi.state.textContent = enabled ? (loading ? '识别中…' : '已开启') : '已关闭';
    cardCoverUi.status.textContent = cardCoverStatusText();
    cardCoverUi.refresh.disabled = !enabled || loading;
    if (cardCoverUi.skip) {
        cardCoverUi.skip.checked = state.characterCardCoverSkipCovered === true;
        cardCoverUi.skip.disabled = !enabled;
    }
}

function cancelCardCoverScan() {
    cardCoverScan?.controller?.abort();
    cardCoverScan = null;
}

function queueCardCoverScan(force = false) {
    if (!state.characterCardCovers || !shelfIsActive()) return;
    if (cardCoverScan && !force) return;
    cancelCardCoverScan();
    const load = adapter?.loadChatBookOwners;
    if (typeof load !== 'function') {
        cardCoverScan = { controller: null, loading: false, failed: false, books: new Map() };
        rebuildCardCoverMap();
        return;
    }
    const currentAdapter = adapter;
    const session = shelfSession;
    const controller = new AbortController();
    const request = { controller, loading: true, failed: false, books: new Map() };
    cardCoverScan = request;
    updateCardCoverSettings();
    void (async () => {
        try {
            const result = await load.call(currentAdapter, controller.signal);
            if (cardCoverScan !== request) return;
            request.books = result?.books ?? new Map();
            request.failed = Boolean(result?.failed);
        } catch (error) {
            if (cardCoverScan !== request) return;
            request.failed = true;
            console.warn('[WBV] 识别角色聊天书失败', error);
        }
        if (cardCoverScan !== request) return;
        request.loading = false;
        if (session !== shelfSession || !shelfIsActive()) return;
        rebuildCardCoverMap();
        renderShelf();
        if (state.reader.open) renderReaderHead();
    })();
}

function setCardCoversEnabled(enabled) {
    if (state.characterCardCovers === enabled) return;
    if (!writeSetting('characterCardCovers', enabled)) {
        toast('设置未保存，请检查浏览器存储后重试');
        updateCardCoverSettings();
        return;
    }
    state.characterCardCovers = enabled;
    if (!enabled) cancelCardCoverScan();
    rebuildCardCoverMap();
    renderShelf();
    if (state.reader.open) renderReaderHead();
    if (enabled) queueCardCoverScan(true);
}

function setCardCoverSkipCovered(skip) {
    skip = skip === true;
    if (state.characterCardCoverSkipCovered === skip) return;
    if (!writeSetting('characterCardCoverSkipCovered', skip)) {
        toast('设置未保存，请检查浏览器存储后重试');
        updateCardCoverSettings();
        return;
    }
    state.characterCardCoverSkipCovered = skip;
    updateCardCoverSettings();
    renderShelf();
    if (state.reader.open) renderReaderHead();
}

function openSelectedCoverEditor() {
    const name = state.selected, library = coverLibrary, session = shelfSession;
    if (!name || !library) return;
    const model = effectiveBookModel(name);
    const isCurrent = () => session === shelfSession && coverLibrary === library
        && shelfIsActive() && state.books.some((book) => book.name === name);
    openCoverEditor({ name, library, isCurrent, modelId: model.id, modelName: model.name, oldCover: legacyCoverOf(name),
        modal: openModal,
        frame: (edited) => bookFaceHtml(model, { className: 'wbv-cover-sample', color: coverColor(name, state.lastSlice), edited }),
        apply() {
            updateCardCoverSettings();
            renderShelf();
            if (state.reader.open) renderReaderHead();
            toast('已保存本书的封面设计');
        },
    });
}

function groupsOfBook(name) {
    return Object.keys(state.groups).filter((group) => (state.groups[group] || []).includes(name));
}

function matchesShelfGroup(name, group) {
    const binding = bindingsFor(name);
    switch (group) {
        case 'global': return binding.global;
        case 'enabled': return usageIsOn(binding);
        case 'disabled': return !usageIsOn(binding);
        case 'character': return binding.characters.some((character) => character.roleBook);
        case 'chat': return Boolean(binding.chatName || shelfChatBooks?.names.has(name));
        default: return true;
    }
}

function bookIsInScope(name) {
    if (state.chatOnly && !usageIsOn(bindingsFor(name))) return false;
    if (state.shelfGroup === 'recent') return recentBooks().some((book) => book.name === name);
    return matchesShelfGroup(name, state.shelfGroup);
}

function booksInScope() {
    const base = state.shelfGroup === 'recent' ? recentBooks() : state.books;
    return base.filter(({ name }) => (!state.chatOnly || usageIsOn(bindingsFor(name)))
        && matchesShelfGroup(name, state.shelfGroup));
}

const searchKey = (value) => String(value ?? '').trim().toLowerCase();
let chatBookSearch = null;
let shelfChatBooks = null;

function cancelShelfChatBooks() {
    shelfChatBooks?.controller.abort();
    shelfChatBooks = null;
}

function queueShelfChatBooks(force = false) {
    if (!shelfIsActive() || state.groupKind !== 'shelf' || !adapter.loadShelfChatBooks || (shelfChatBooks && !force)) return;
    const previous = shelfChatBooks?.names ?? new Set();
    cancelShelfChatBooks();
    const controller = new AbortController();
    const request = { controller, names: previous, loading: true, failed: false };
    shelfChatBooks = request;
    const currentAdapter = adapter;
    void (async () => {
        try {
            const result = await currentAdapter.loadShelfChatBooks(controller.signal);
            if (shelfChatBooks !== request) return;
            request.names = result.names;
            request.failed = result.failed;
        } catch (error) {
            if (shelfChatBooks !== request) return;
            request.failed = true;
            console.warn('[WBV] 读取书架聊天书失败', error);
        }
        if (shelfChatBooks !== request) return;
        request.loading = false;
        renderGroups();
        renderShelfSelection();
    })();
}

// 角色 → 绑定世界书的快照。角色被删除后宿主会立刻把它移出角色列表，
// 只有删除前的快照能回答「这个角色绑过哪些书」。
let characterBookSnapshot = new Map();

function snapshotCharacterBooks() {
    const next = new Map();
    const entryOf = (avatar, name) => {
        if (!next.has(avatar)) next.set(avatar, { name, books: new Map() });
        return next.get(avatar);
    };
    for (const binding of state.bindings.values()) {
        for (const character of binding.characters) {
            if (!character.avatar) continue;
            const entry = entryOf(character.avatar, character.name);
            const book = entry.books.get(binding.name) ?? { roleBook: false, chatBook: false };
            book.roleBook = book.roleBook || Boolean(character.roleBook);
            book.chatBook = book.chatBook || Boolean(character.chatBook);
            entry.books.set(binding.name, book);
        }
    }
    for (const [bookName, targets] of chatBookSearch?.books ?? []) {
        for (const [avatar, character] of targets) {
            const entry = entryOf(avatar, character.name);
            const book = entry.books.get(bookName) ?? { roleBook: false, chatBook: false };
            book.chatBook = true;
            entry.books.set(bookName, book);
        }
    }
    characterBookSnapshot = next;
}

function cancelChatBookSearch() {
    if (!chatBookSearch) return;
    clearTimeout(chatBookSearch.timer);
    chatBookSearch.controller.abort();
    chatBookSearch = null;
}

function queueChatBookSearch(force = false) {
    if (!shelfIsActive()) return;
    const query = searchKey(state.query);
    const request = query ? adapter.getCharacterSearch?.(query) : null;
    if (!request?.targets?.length || !adapter.loadCharacterChatBooks) {
        cancelChatBookSearch();
        return;
    }
    const key = JSON.stringify([request.currentAvatar, request.currentChat,
        request.targets.map(({ avatar, name }) => [avatar, name])]);
    if (!force && chatBookSearch?.key === key) return;
    cancelChatBookSearch();

    const currentAdapter = adapter;
    const controller = new AbortController();
    const pending = { key, controller, loading: true, failed: false, books: new Map(), timer: null };
    chatBookSearch = pending;
    pending.timer = setTimeout(async () => {
        try {
            const result = await currentAdapter.loadCharacterChatBooks(request.targets, { ...request, signal: controller.signal });
            if (chatBookSearch !== pending) return;
            pending.books = result.books;
            pending.failed = result.failed;
        } catch (error) {
            if (chatBookSearch !== pending || controller.signal.aborted) return;
            pending.failed = true;
            console.warn('[WBV] 读取历史聊天书失败', error);
        } finally {
            if (root && chatBookSearch === pending) {
                pending.loading = false;
                snapshotCharacterBooks();
                rebuildCardCoverMap();
                renderShelfSelection();
                if (state.reader.open) renderReaderHead();
            }
        }
    }, 230);
}

/* ------------------------------------------------------------------ */
/* 删除角色后的世界书清理                                              */
/* ------------------------------------------------------------------ */

let characterCleanupBusy = false;

function queueCharacterBookCleanup(payload) {
    if (!shelfPromptEnabled('askCharacterCleanup')) return;
    const session = shelfSession;
    // 事件触发的瞬间先留住旧快照：宿主的绑定刷新（setTimeout 0）会重建快照，
    // 被删角色会从中消失，差集必须用刷新前的这份。
    const snapshot = characterBookSnapshot;
    // 原版事件参数是 { id, character }，优先精确定位被删角色。
    const hinted = payload?.character?.avatar ?? payload?.avatar ?? payload?.data?.avatar ?? null;
    let tries = 0;
    let previousMissing = null;
    let previousBooksKey = null;
    const attempt = () => {
        if (session !== shelfSession || !shelfIsActive() || characterCleanupBusy || !shelfPromptEnabled('askCharacterCleanup')) return;
        const alive = new Set((adapter.getCharacterSearch?.('')?.targets ?? []).map((target) => target.avatar));
        let candidates = null;
        if (hinted) {
            // 有精确参数就不怕列表瞬时清空；列表没刷新完（被删角色仍在）时等它消失再问。
            if (!alive.has(hinted) && snapshot.has(hinted)) candidates = [hinted];
        } else if (alive.size) {
            // 宿主重建角色列表时会先清空数组再异步回填，空列表是瞬时状态，不能信。
            // 拿不到事件参数时靠差集：连续两次结果一致才认定，避免列表重建期间误判。
            const missing = [...snapshot.keys()].filter((avatar) => !alive.has(avatar));
            if (missing.length && previousMissing && previousMissing.join() === missing.join()) candidates = missing;
            previousMissing = missing;
        }
        // TauriTavern 删角色后会自行删除「孤儿书」，等它清理完（连续两次书目一致）再弹，
        // 避免列出或去删宿主已经删掉的书。
        const booksKey = candidates
            ? candidates.map((avatar) => [...(snapshot.get(avatar)?.books.keys() ?? [])]
                .filter((name) => state.books.some((book) => book.name === name)).sort().join('|')).join(';')
            : null;
        if (candidates && booksKey === previousBooksKey) {
            offerCharacterBookCleanup(candidates.map((avatar) => [avatar, snapshot.get(avatar)]));
            return;
        }
        previousBooksKey = booksKey;
        if (++tries < 8) setTimeout(attempt, 250);
    };
    setTimeout(attempt, 350);
}

async function offerCharacterBookCleanup(deleted) {
    for (const [avatar, entry] of deleted) {
        characterBookSnapshot.delete(avatar);
        const items = [];
        for (const [name, flags] of entry.books) {
            if (!state.books.some((book) => book.name === name)) continue;
            const binding = bindingsFor(name);
            const sharedByCharacter = binding.characters.some((character) => character.avatar !== avatar);
            const sharedByChat = [...(chatBookSearch?.books.get(name)?.keys() ?? [])].some((other) => other !== avatar);
            items.push({ name, ...flags, shared: sharedByCharacter || sharedByChat, global: binding.global });
        }
        if (!items.length) continue;
        const selected = await characterBookCleanupDialog(entry.name, items);
        if (!selected?.length || !shelfIsActive()) continue;
        // 弹窗期间宿主（如 TauriTavern 的孤儿书清理）可能已删掉某些书，确认时再核一遍。
        const aliveBooks = new Set((await adapter.getBooks()).map((book) => book.name));
        const targets = selected.filter((name) => aliveBooks.has(name));
        if (!targets.length) continue;
        characterCleanupBusy = true;
        let removed = 0;
        let failed = 0;
        try {
            for (const name of targets) {
                try {
                    await adapter.deleteBook(name, { confirmed: true, silent: true });
                    removed++;
                } catch (error) {
                    failed++;
                    console.error('[WBV] 随角色删除世界书失败', name, error);
                }
            }
        } finally {
            characterCleanupBusy = false;
        }
        if (removed) await refreshBooks();
        if (removed && failed) toast(`已删除 ${removed} 本世界书，${failed} 本删除失败`);
        else if (removed) toast(`已随角色「${entry.name}」删除 ${removed} 本世界书`);
        else if (failed) toast('世界书删除失败，请在书架重试');
    }
}

function characterBookCleanupDialog(characterName, items) {
    const { body, close, onDismiss } = openModal(`
        <form class="wbv-book-cleanup-form">
            <h3>要和世界书一起删除吗？</h3>
            <p>角色「${esc(characterName)}」已删除。它曾绑定以下世界书，勾选要一起删除的：</p>
            <div class="wbv-book-cleanup-list">
                ${items.map((item, index) => `
                    <label class="wbv-book-cleanup-item">
                        <input type="checkbox" data-index="${index}" ${item.shared || item.global ? '' : 'checked'}>
                        <span class="wbv-book-cleanup-name">${esc(item.name)}</span>
                        <span class="wbv-book-cleanup-tags">
                            ${item.roleBook ? '<em>角色书</em>' : ''}${item.chatBook ? '<em>聊天书</em>' : ''}
                            ${item.shared ? '<em class="is-warn">仍被其他角色使用</em>' : ''}
                            ${item.global ? '<em class="is-warn">全局启用中</em>' : ''}
                        </span>
                    </label>
                `).join('')}
            </div>
            <p class="wbv-book-cleanup-note">未勾选的世界书会保留。共享的书删除后会影响其他角色，请谨慎勾选。</p>
            <div class="wbv-modal-actions">
                <button type="button" data-role="cleanup-cancel">保留世界书</button>
                <button type="submit" class="primary is-danger" data-role="cleanup-ok">删除所选</button>
            </div>
        </form>
    `);
    const form = body.querySelector('form');
    const ok = form.querySelector('[data-role="cleanup-ok"]');
    const cancel = form.querySelector('[data-role="cleanup-cancel"]');
    const boxes = [...form.querySelectorAll('input[type="checkbox"]')];
    const sync = () => {
        const count = boxes.filter((box) => box.checked).length;
        ok.disabled = !count;
        ok.textContent = count ? `删除所选（${count}）` : '删除所选';
    };
    for (const box of boxes) box.addEventListener('change', sync);
    sync();
    return new Promise((resolve) => {
        const finish = (value) => {
            close();
            resolve(value);
        };
        onDismiss(() => finish(null));
        cancel.addEventListener('click', () => finish(null));
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (ok.disabled) return;
            finish(boxes.filter((box) => box.checked).map((box) => items[Number(box.dataset.index)].name));
        });
        cancel.focus({ preventScroll: true });
    });
}

function currentList() {
    const query = searchKey(state.query);
    const books = booksInScope().filter(({ name }) => (!state.activeGroup || state.groups[state.activeGroup]?.includes(name))
        && (!query || searchKey(name).includes(query)
            || bindingsFor(name).characters.some((character) => searchKey(character.name).includes(query))
            || chatBookSearch?.books.has(name)));
    if (!state.pinnedBooks.length) return books;
    const visible = new Map(books.map((book) => [book.name, book]));
    const pinned = [];
    for (const name of state.pinnedBooks) {
        if (visible.has(name)) pinned.push(visible.get(name));
        visible.delete(name);
    }
    return [...pinned, ...visible.values()];
}

function clearBookSelection() {
    selectedLoadRequest++;
    state.selected = null;
    state.selectedData = null;
    state.selectedLoading = false;
    state.gridOpenedBook = null;
}

// 筛选掉已选的书就回到未选状态，不用另一本书补位。
function reconcileScopedSelection() {
    if (state.selected && (!bookIsInScope(state.selected)
        || (state.activeGroup && !state.groups[state.activeGroup]?.includes(state.selected)))) clearBookSelection();
}

function renderShelfSelection() {
    reconcileScopedSelection();
    renderTop();
    renderShelf();
}

function setGroupFilter(kind = null, group = null) {
    clearSortSelection();
    state.groupKind = kind;
    state.activeGroup = kind === 'personal' ? group : null;
    state.shelfGroup = kind === 'shelf' ? group : null;
    state.page = 0;
    if (kind === 'shelf') queueShelfChatBooks();
    else cancelShelfChatBooks();
    renderGroups();
    renderShelfSelection();
}

function pageSize() {
    return state.mode === 'grid' ? 6 : state.shelfBooksPerLayer;
}

// 容量只在侧面书架的排序界面计算。横屏移动设备仍使用屏幕短边作为宽度上限。
function measureShelfCapacity() {
    const zoneWidth = refs.shelfContent.clientWidth;
    if (!zoneWidth) return null;
    const viewport = document.documentElement.clientWidth || window.innerWidth;
    const portrait = Math.min(window.screen.width, window.screen.height);
    const mobile = window.matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    const style = getComputedStyle(root);
    const size = (property, fallback) => parseFloat(style.getPropertyValue(property)) || fallback;
    const horizontalPadding = size('padding-left', 0) + size('padding-right', 0);
    const horizontalBorders = size('border-left-width', 0) + size('border-right-width', 0);
    const rootInset = horizontalPadding + horizontalBorders;
    const viewportInset = viewport - zoneWidth;
    const hostInset = viewportInset >= rootInset && viewportInset <= 64 ? viewportInset - rootInset : 0;
    // 窄屏切到竖屏后，书架会使用原本的紧凑内边距。
    const portraitPadding = portrait <= 520 ? 2 * size('--wbv-root-compact-inline-pad', 8) : horizontalPadding;
    const width = mobile && portrait > 0
        ? Math.min(zoneWidth, portrait - portraitPadding - horizontalBorders - hostInset) : zoneWidth;
    const sides = size('--wbv-shelf-board-pad', 7) + size('--wbv-shelf-board-border', 1) + size('--wbv-shelf-side', 9);
    const available = Math.max(0, width - 2 * sides);
    const minSpine = size('--wbv-spine-min', 16);
    const gap = size('--wbv-shelf-gap', 3);
    const face = Math.min(size('--wbv-shelf-face-max', 120), available * size('--wbv-shelf-face-share', 0.34));
    const expansion = Math.max(0, face - minSpine);
    return Math.max(1, Math.floor((available - expansion + gap) / (minSpine + gap)));
}

function updateShelfCapacity() {
    if (!state.sorting || state.mode !== 'shelf') return;
    state.shelfCapacity = measureShelfCapacity();
    refs.shelfBookCount.disabled = state.shelfCapacity === null;
}

async function changeShelfBookCount() {
    if (!state.sorting || state.mode !== 'shelf') return;
    updateShelfCapacity();
    const max = state.shelfCapacity;
    if (max === null) return;
    const session = shelfSession;
    const count = await promptDialog({
        title: '每层书量',
        text: `按竖屏宽度每层最多 ${max} 本。左右留一点空间给选中的书翻转。输入 ${DEFAULT_SHELF_BOOKS} 可恢复原版。`,
        value: state.shelfBooksPerLayer,
        inputMode: 'numeric',
        confirm: '保存',
        validate: (value) => {
            const text = value.trim().replace(/[０-９]/g, (digit) => String('０１２３４５６７８９'.indexOf(digit)));
            const number = /^[0-9]+$/.test(text) ? Number(text) : 0;
            updateShelfCapacity();
            const limit = state.shelfCapacity ?? max;
            if (!Number.isSafeInteger(number) || number < 1 || (number > limit && number !== DEFAULT_SHELF_BOOKS)) {
                throw new Error(`请输入 1 到 ${limit} 之间的整数${limit < DEFAULT_SHELF_BOOKS ? `，或输入 ${DEFAULT_SHELF_BOOKS} 恢复原版` : ''}。`);
            }
            if (!writeSetting('shelfBooksPerLayer', number)) throw new Error('书量未保存，请检查浏览器存储后重试。');
            return number;
        },
    });
    if (count === null || session !== shelfSession || count === state.shelfBooksPerLayer) return;
    const list = currentList();
    const anchor = list[state.page * pageSize()]?.name;
    state.shelfBooksPerLayer = count;
    state.page = anchor ? pageOfBook(anchor) : 0;
    renderShelf();
}

function shelfPageCount(list = currentList()) {
    return Math.max(1, Math.ceil(list.length / pageSize()));
}

function wireShelfSwipe(content) {
    let swipe = null;
    const enabled = () => refs.shelfContent === content && shelfIsActive()
        && state.mode === 'shelf' && !state.sorting && !state.reader.open && !dismissPanelDialog;
    content.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'touch' || !enabled() || !event.target.closest('.wbv-shelf-board')) return;
        if (!event.isPrimary) { swipe = null; return; }
        const row = event.target.closest('.wbv-shelf-row');
        swipe = { id: event.pointerId, page: state.page, x: event.clientX, y: event.clientY,
            row, scroll: row?.scrollLeft || 0, intent: '' };
    });
    content.addEventListener('pointermove', (event) => {
        if (swipe?.id !== event.pointerId) return;
        if (!enabled() || swipe.page !== state.page) { swipe = null; return; }
        const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
        if (!swipe.intent) {
            if (Math.abs(dy) >= 12 && Math.abs(dy) >= Math.abs(dx)) { swipe = null; return; }
            if (Math.abs(dx) < 12 || Math.abs(dx) <= Math.abs(dy) * 1.35) return;
            const remaining = swipe.row ? swipe.row.scrollWidth - swipe.row.clientWidth - swipe.scroll : 0;
            // 极窄屏若当层没显示全，先保留层内横移；在书架底板仍可直接翻层。
            swipe.intent = (dx < 0 ? remaining : swipe.scroll) > 2 ? 'scroll' : 'page';
            content.setPointerCapture(event.pointerId);
        }
        if (swipe.intent === 'scroll') swipe.row.scrollLeft = swipe.scroll - dx;
    });
    content.addEventListener('pointerup', (event) => {
        if (swipe?.id !== event.pointerId) return;
        const { page, x, y, intent } = swipe;
        swipe = null;
        const dx = event.clientX - x, dy = event.clientY - y;
        if (intent !== 'page' || !enabled() || page !== state.page || Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
        const direction = dx < 0 ? 1 : -1;
        const next = page + direction;
        if (next >= 0 && next < shelfPageCount()) setShelfPage(next, direction);
    });
    content.addEventListener('pointercancel', (event) => { if (swipe?.id === event.pointerId) swipe = null; });
}

function setShelfPage(page, dragDirection = 0) {
    if (!dragDirection) finishShelfDrag();
    state.page = clamp(page, 0, shelfPageCount() - 1);
    refs.pageNumber.value = String(state.page + 1);
    renderShelf(dragDirection ? { direction: dragDirection } : null);
}

function jumpToShelfPage() {
    const input = refs.pageNumber;
    const text = input.value.trim().replace(/[０-９]/g, (digit) => String('０１２３４５６７８９'.indexOf(digit)));
    const page = /^[0-9]+$/.test(text) ? Number(text) : 0;
    const pages = shelfPageCount();
    if (page < 1 || page > pages) {
        toast(`请输入 1 到 ${pages} 之间的整数层码`);
        input.focus();
        input.select();
        return;
    }
    setShelfPage(page - 1);
}

function pageOfBook(name) {
    const list = currentList();
    const index = list.findIndex((book) => book.name === name);
    if (index < 0) return 0;
    return Math.floor(index / pageSize());
}

function countEntries(data) {
    return data && data.entries ? Object.keys(data.entries).length : null;
}

/* 只处理当前书架页、选中的详情和打开的目录；不扫描整座书架。 */
const bookTokenMetrics = new Map();
const savedTextTokens = new Map();
let runningBookMetrics = 0;

function savedTokenCount(text) {
    if (!text) return Promise.resolve(0);
    if (savedTextTokens.has(text)) return savedTextTokens.get(text);
    const count = adapter?.countTokens;
    const promise = Promise.resolve().then(() => count?.(text)).then((value) => (
        Number.isSafeInteger(value) && value >= 0 ? value : null
    )).catch(() => null).then((value) => {
        if (value === null && savedTextTokens.get(text) === promise) savedTextTokens.delete(text);
        return value;
    });
    savedTextTokens.set(text, promise);
    if (savedTextTokens.size > 1500) savedTextTokens.delete(savedTextTokens.keys().next().value);
    return promise;
}

function rememberBookMetrics(name, data) {
    if (!name || !data?.entries) return;
    const previous = bookTokenMetrics.get(name);
    if (previous?.data === data) return;
    bookTokenMetrics.set(name, { data, count: countEntries(data), total: null, status: 'waiting' });
}

function wantedBookMetrics() {
    const names = new Set();
    if (!shelfIsActive()) return names;
    if (state.reader.open && !state.reader.loading && state.reader.name) names.add(state.reader.name);
    if (state.selected && !state.selectedLoading) names.add(state.selected);
    if (state.mode === 'shelf' && !state.reader.open) {
        for (const book of state.lastSlice || []) {
            if (book.name !== state.selected || !state.selectedLoading) names.add(book.name);
        }
    }
    return names;
}

function bookTokenLabel(name) {
    const metrics = bookTokenMetrics.get(name);
    if (metrics?.status === 'failed') return '总启用：不可用';
    return metrics?.status === 'ready' ? `总启用：${metrics.total} token` : '总启用：计算中…';
}

function spineWidth(metrics) {
    if (metrics?.count == null) return 23;
    // 条目数仍决定主要厚度，但限制宽度，给每层两侧留出空间。
    const entries = Math.min(17, 5 * Math.log2(1 + metrics.count / 5));
    const tokens = Math.min(2, 0.45 * Math.log10(1 + (metrics.total ?? 0)));
    return Math.round(18 + entries + tokens);
}

function paintBookMetrics(name) {
    if (!shelfIsActive()) return;
    if (!shelfDrag?.ghost) {
        for (const spine of refs.shelfContent.querySelectorAll('.wbv-shelf-book')) {
            if (spine.dataset.book === name) spine.style.setProperty('--w', `${spineWidth(bookTokenMetrics.get(name))}px`);
        }
    }
    for (const node of root.querySelectorAll('[data-metric-book]')) {
        if (node.dataset.metricBook === name) node.textContent = bookTokenLabel(name);
    }
}

async function calculateBookMetrics(name, metrics) {
    const active = () => bookTokenMetrics.get(name) === metrics && wantedBookMetrics().has(name);
    try {
        if (!metrics.data) {
            const data = await adapter.openBook(name);
            if (!active()) return;
            if (!data?.entries) throw new Error('无法读取条目');
            metrics.data = data;
            metrics.count = countEntries(data);
            paintBookMetrics(name);
        }
        let total = 0;
        for (const entry of Object.values(metrics.data.entries)) {
            if (!entry || entry.disable || typeof entry.content !== 'string' || !entry.content) continue;
            if (!active()) return;
            const result = await savedTokenCount(entry.content);
            if (result === null) throw new Error('宿主 Token 计数不可用');
            total += result;
        }
        if (!active()) return;
        metrics.total = total;
        metrics.status = 'ready';
    } catch {
        if (bookTokenMetrics.get(name) === metrics) metrics.status = 'failed';
    } finally {
        if (bookTokenMetrics.get(name) === metrics && metrics.status === 'running') metrics.status = 'waiting';
        runningBookMetrics--;
        paintBookMetrics(name);
        queueBookMetrics();
    }
}

function queueBookMetrics() {
    const wanted = wantedBookMetrics();
    if (bookTokenMetrics.size > 32) {
        for (const name of bookTokenMetrics.keys()) {
            if (bookTokenMetrics.size <= 32) break;
            if (!wanted.has(name)) bookTokenMetrics.delete(name);
        }
    }
    for (const name of wanted) {
        if (runningBookMetrics >= 3) return;
        const metrics = bookTokenMetrics.get(name) || { data: null, count: null, total: null, status: 'waiting' };
        if (metrics.status !== 'waiting') continue;
        bookTokenMetrics.set(name, metrics);
        metrics.status = 'running';
        runningBookMetrics++;
        void calculateBookMetrics(name, metrics);
    }
}

function resetBookMetrics() {
    savedTextTokens.clear();
    bookTokenMetrics.clear();
    renderShelf();
    if (state.reader.open) {
        renderReaderHead();
        refreshEntryTokenBadges();
        for (const textarea of refs.tocList.querySelectorAll('textarea[data-field="content"]')) updateContentTokens(textarea);
    }
}

async function refreshBooks({ loadSelected = false } = {}) {
    if (!shelfIsActive()) return;
    const session = shelfSession;
    let books = [];
    try {
        books = (await adapter.getBooks()) || [];
        if (session !== shelfSession) return;
    } catch (error) {
        console.error('[WBV] 读取世界书列表失败', error);
        return;
    }

    const currentNames = new Set(books.map(({ name }) => name));
    for (const name of bookTokenMetrics.keys()) if (!currentNames.has(name)) bookTokenMetrics.delete(name);
    const previous = state.selected;
    state.books = books;
    readBindingState();
    queueChatBookSearch();
    if (state.characterCardCovers) queueCardCoverScan();
    ensureColors();

    const rename = state.pendingRename;
    if (rename && !currentNames.has(rename.from) && currentNames.has(rename.to)) {
        state.pendingRename = null;
        renameVisuals(rename.from, rename.to);
        if (state.selected === rename.from) state.selected = rename.to;
        try { await coverLibrary?.rename(rename.from, rename.to); }
        catch (error) {
            console.warn('[WBV] 重命名时未能移动本地封面设计', error);
            if (session === shelfSession) toast('书名已更新，但封面设计未能同步改名');
        }
        if (session !== shelfSession) return;
    }

    const byName = new Map(books.map((book) => [book.name, book]));
    state.books = [];
    for (const name of state.bookOrder) {
        if (byName.has(name)) state.books.push(byName.get(name));
        byName.delete(name);
    }
    state.books.push(...byName.values());
    const pins = state.pinnedBooks.filter((name) => currentNames.has(name));
    if (pins.length !== state.pinnedBooks.length) {
        state.pinnedBooks = pins;
        if (!state.orderDirty) saveShelfOrder();
    }
    let removedEdits = false;
    for (const name of state.recentEdits.keys()) {
        if (!currentNames.has(name)) removedEdits = state.recentEdits.delete(name) || removedEdits;
    }
    if (removedEdits) saveRecentEdits();
    if (state.groupKind === 'shelf') queueShelfChatBooks();
    pruneGroups();
    const overrides = Object.entries(state.bookModelOverrides);
    const validOverrides = overrides.filter(([name, id]) => books.some((book) => book.name === name)
        && BOOK_MODELS.some((model) => model.id === id));
    if (validOverrides.length !== overrides.length) {
        const next = Object.assign(Object.create(null), Object.fromEntries(validOverrides));
        if (writeJson(KEYS.bookModelOverrides, next)) state.bookModelOverrides = next;
    }

    if (state.selected && !currentNames.has(state.selected)) clearBookSelection();

    if (state.gridOpenedBook !== state.selected) state.gridOpenedBook = null;

    if (state.activeGroup && !Object.hasOwn(state.groups, state.activeGroup)) {
        state.activeGroup = null;
    }

    reconcileScopedSelection();
    const shouldLoad = state.selected && (loadSelected || previous !== state.selected || !state.selectedData);
    if (shouldLoad) {
        await loadSelectedData();
        if (session !== shelfSession) return;
    }

    state.page = clamp(state.page, 0, shelfPageCount() - 1);
    renderTop();
    renderShelf();
    renderGroups();
    renderToolbar();
    if (state.reader.open) {
        renderReader();
    }
}

let selectedLoadRequest = 0;

async function loadSelectedData() {
    if (!shelfIsActive()) return;
    const name = state.selected;
    const session = shelfSession;
    const request = ++selectedLoadRequest;
    if (!name) {
        state.selectedData = null;
        state.selectedLoading = false;
        return;
    }
    state.selectedLoading = true;
    renderShelf();
    let data = null;
    try {
        data = await adapter.openBook(name);
    } catch (error) {
        console.error('[WBV] 读取世界书内容失败', error);
    }
    if (session !== shelfSession || request !== selectedLoadRequest || name !== state.selected) return;
    state.selectedData = data;
    state.selectedLoading = false;
}

async function selectBook(name, { keepReader = false } = {}) {
    if (!shelfIsActive() || !name || !bookIsInScope(name)) return;
    const session = shelfSession;
    const changed = state.selected !== name;
    state.selected = name;
    if (changed) state.selectedData = null;
    if (state.mode === 'grid') state.gridOpenedBook = name;
    state.page = pageOfBook(name);
    if (state.reader.open && !keepReader) {
        state.reader.open = false;
        state.reader.session++;
        resetBatchMode();
        scope?.classList.remove('wbv-reading');
    }
    renderTop();
    renderShelf();
    if (changed || !state.selectedData) {
        await loadSelectedData();
        if (session === shelfSession) renderShelf();
    }
}

/* ------------------------------------------------------------------ */
/* 渲染：顶部 / 工具栏 / 分组                                           */
/* ------------------------------------------------------------------ */

function renderTop() {
    if (!refs.bookname) return;
    const name = state.selected;
    refs.bookname.textContent = name || (state.books.length ? '未选择世界书' : '还没有世界书');
    const binding = bindingsFor(name);
    const setStatus = (button, on, label, detail) => {
        button.classList.toggle('on', on);
        button.classList.toggle('off', !on);
        button.setAttribute('aria-label', `${label}：${detail}`);
        button.title = `${label}：${detail}`;
    };
    setStatus(refs.statusGlobal, binding.global, '全局书', name ? (binding.global ? '已开启，点击关闭' : '未开启，点击开启') : '未选择世界书');
    refs.statusGlobal.setAttribute('aria-pressed', String(binding.global));
    refs.statusGlobal.disabled = !name;
    const charReady = Boolean(name) && state.hasCharacter;
    setStatus(refs.statusCharacter, binding.currentCharacter, '角色书', !name ? '未选择世界书'
        : !state.hasCharacter ? '请先打开一个角色聊天窗口'
        : binding.currentCharacter ? '已绑定当前窗口的角色，点击取消绑定'
        : '未绑定，点击绑定到当前窗口的角色');
    refs.statusCharacter.setAttribute('aria-pressed', String(binding.currentCharacter));
    refs.statusCharacter.disabled = !charReady;
    const chatReady = Boolean(name) && state.hasChat;
    setStatus(refs.statusChat, Boolean(binding.chatName), '聊天书', !name ? '未选择世界书'
        : !state.hasChat ? '请先打开一个聊天窗口'
        : binding.chatName ? `已绑定当前聊天：${binding.chatName}，点击取消绑定`
        : '未绑定，点击绑定到当前聊天窗口');
    refs.statusChat.setAttribute('aria-pressed', String(Boolean(binding.chatName)));
    refs.statusChat.disabled = !chatReady;
}

function renderToolbar() {
    if (refs.modeBtn) {
        refs.modeBtn.textContent = state.mode === 'grid' ? '书架' : '网格';
    }
    if (refs.chatFilter) {
        refs.chatFilter.disabled = !state.hasChat;
        refs.chatFilter.classList.toggle('active', state.chatOnly);
        refs.chatFilter.setAttribute('aria-pressed', String(state.chatOnly));
        refs.chatFilter.title = !state.hasChat ? '请先打开一个聊天'
            : state.chatOnly ? '取消本窗口世界书筛选' : '只看当前聊天的全局书、角色书和聊天书';
    }
}

function renderGroups() {
    if (!refs.groupStrip) return;
    refs.groupStrip.classList.toggle('show', state.showGroups);
    root.querySelector('[data-act="view-groups"]')?.setAttribute('aria-expanded', String(state.showGroups));
    if (!state.showGroups) {
        refs.groupStrip.innerHTML = '';
        return;
    }

    const kind = state.groupKind;
    const chip = (action, group, label, active, count) =>
        `<button class="wbv-group-chip ${active ? 'active' : ''}" type="button" data-act="${action}" data-group="${esc(group)}" aria-pressed="${active}">${esc(label)}${count == null ? '' : ` <small>${count}</small>`}</button>`;
    const row = (label, items) => `<div class="wbv-group-row" role="group" aria-label="${label}">${items.join('')}</div>`;
    let html = row('分组方式', [
        chip('filter-kind', '', '全部', kind === null, state.books.length),
        chip('filter-kind', 'personal', '个人分组', kind === 'personal'),
        chip('filter-kind', 'shelf', '书架分组', kind === 'shelf'),
    ]);
    if (kind === 'personal') {
        const names = Object.keys(state.groups);
        html += row('个人分组', [
            ...names.map((name) => chip('filter-group', name, name, state.activeGroup === name, state.groups[name].length)),
            '<button class="wbv-group-chip" type="button" data-act="manage-book-groups" aria-haspopup="dialog">管理分组</button>',
            ...(names.length ? [] : ['<span class="wbv-group-note">还没有分组，点「管理分组」添加</span>']),
        ]);
    } else if (kind === 'shelf') {
        html += row('书架分组', [...SHELF_GROUPS].map(([id, label]) => {
            const count = id === 'recent' ? recentBooks().length : state.books.filter(({ name }) => matchesShelfGroup(name, id)).length;
            const pending = id === 'chat' && shelfChatBooks?.loading;
            return chip('filter-shelf-group', id, label, state.shelfGroup === id, pending ? '…' : count);
        }));
    }
    if (refs.groupStrip.innerHTML !== html) {
        const focused = document.activeElement;
        const focusKey = refs.groupStrip.contains(focused) ? [focused.dataset.act, focused.dataset.group] : null;
        refs.groupStrip.innerHTML = html;
        if (focusKey) [...refs.groupStrip.querySelectorAll('button')].find((button) =>
            button.dataset.act === focusKey[0] && button.dataset.group === focusKey[1])?.focus({ preventScroll: true });
    }
}

/* ------------------------------------------------------------------ */
/* 渲染：书架                                                          */
/* ------------------------------------------------------------------ */

function renderShelf(sortMotion = null) {
    if (!root || !refs.shelfZone) return;
    const list = currentList();
    if (shelfDrag && !shelfDragIsCurrent(shelfDrag, list)) finishShelfDrag();
    const per = pageSize();
    const pages = shelfPageCount(list);
    state.page = clamp(state.page, 0, pages - 1);
    const page = String(state.page + 1);
    if (refs.pageNumber.defaultValue !== page || document.activeElement !== refs.pageNumber) {
        refs.pageNumber.value = page;
    }
    refs.pageNumber.defaultValue = page;
    refs.pageCount.textContent = `/ ${pages} 层`;
    refs.pageCount.setAttribute('aria-label', `共 ${pages} 层`);
    const preview = shelfDrag?.preview ?? list;
    const slice = preview.slice(state.page * per, state.page * per + per);
    state.lastSlice = slice;

    if (refs.shelfLabel) {
        const scanningShelfChats = state.shelfGroup === 'chat' ? shelfChatBooks : null;
        const searchStatus = chatBookSearch?.loading || scanningShelfChats?.loading ? ' · 正在查找聊天书'
            : chatBookSearch?.failed || scanningShelfChats?.failed ? ' · 部分聊天书未能读取' : '';
        if (state.shelfGroup) {
            refs.shelfLabel.textContent = `${SHELF_GROUPS.get(state.shelfGroup)} · ${list.length} 本${searchStatus}`;
        } else if (state.chatOnly) {
            refs.shelfLabel.textContent = `本窗口世界书 · ${list.length} 本${searchStatus}`;
        } else if (state.query.trim()) {
            refs.shelfLabel.textContent = `搜索结果 · ${list.length} 本${searchStatus}`;
        } else if (state.activeGroup) {
            refs.shelfLabel.textContent = `分组 · ${state.activeGroup} · ${list.length} 本`;
        } else {
            refs.shelfLabel.textContent = state.mode === 'grid' ? '封面书架' : '书架';
        }
    }

    refs.pagePrev.disabled = state.page <= 0;
    refs.pageNext.disabled = state.page >= pages - 1;

    if (!state.selectedLoading) rememberBookMetrics(state.selected, state.selectedData);
    let content = '';
    if (!state.books.length) {
        content = '<div class="wbv-empty">还没有世界书。点「创建」新建一本，或点「导入」放进第一本书。</div>';
    } else if (!list.length) {
        if (chatBookSearch?.loading || (state.shelfGroup === 'chat' && shelfChatBooks?.loading)) {
            content = '<div class="wbv-empty">正在查找聊天书…</div>';
        } else if (state.shelfGroup) {
            const message = state.query.trim() || state.chatOnly ? '没有符合当前筛选条件的世界书。'
                : state.shelfGroup === 'recent' ? '还没有可显示的编辑记录。成功保存世界书修改后，就会在这里看到。'
                : state.shelfGroup === 'chat' && shelfChatBooks?.failed ? '没有找到聊天书，部分聊天未能读取。重新打开「书架分组」可重试。'
                : `没有「${SHELF_GROUPS.get(state.shelfGroup)}」世界书。`;
            content = `<div class="wbv-empty">${message}</div>`;
        } else if (state.chatOnly) {
            const message = booksInScope().length ? '没有符合当前搜索或分组条件的世界书。' : '当前聊天没有绑定或全局开启的世界书。';
            content = `<div class="wbv-empty">${message}</div>`;
        } else {
            content = '<div class="wbv-empty">这一层没有书。换个关键词，或点「全部」分组看看。</div>';
        }
    } else if (state.mode === 'grid') {
        content = `<div class="wbv-grid">${slice.map((book) => gridBookHtml(book, slice)).join('')}</div>`;
    } else {
        content = `<div class="wbv-shelf-board">
            <div class="wbv-shelf-row">${slice.map((book) => spineBookHtml(book, slice)).join('')}</div>
            <div class="wbv-shelf-plank"></div>
        </div>`;
    }

    // 选书和异步读取详情不替换同一排的节点，让正翻、回翻和键盘焦点都能延续。
    const replaced = refs.shelfContentKey !== content;
    if (replaced) {
        cancelShelfSortMotion();
        const focused = document.activeElement;
        const focusedName = refs.shelfContent.contains(focused) ? focused.dataset.book : null;
        const sameDragPage = (shelfDrag || sortMotion?.positions) && !sortMotion?.direction;
        const scrollLeft = sameDragPage ? refs.shelfContent.querySelector('.wbv-shelf-row')?.scrollLeft : 0;
        refs.shelfContent.innerHTML = content;
        refs.shelfContentKey = content;
        for (const button of refs.shelfContent.querySelectorAll('.wbv-shelf-book')) {
            button.style.setProperty('--w', `${spineWidth(bookTokenMetrics.get(button.dataset.book))}px`);
        }
        if (scrollLeft) refs.shelfContent.querySelector('.wbv-shelf-row')?.scrollTo({ left: scrollLeft, behavior: 'instant' });
        if (focusedName && !shelfDrag?.ghost) [...refs.shelfContent.querySelectorAll('[data-book]')].find((button) =>
            button.dataset.book === focusedName)?.focus({ preventScroll: true });
    }
    paintShelfSelection(slice);
    const showDetail = !state.sorting && (!state.query.trim() || list.some(({ name }) => name === state.selected));
    const detail = showDetail ? detailHtml(slice) : '';
    if (refs.shelfDetailKey !== detail) {
        refs.shelfDetail.innerHTML = detail;
        refs.shelfDetailKey = detail;
    }
    renderSortControls(list);
    if (sortMotion) animateShelfSort(sortMotion);
    queueBookMetrics();
}

const renderedShelfFaces = new WeakMap();

function paintShelfSelection(slice) {
    const selected = !state.sorting ? state.selected : null;
    for (const button of refs.shelfContent.querySelectorAll('[data-book]')) {
        const name = button.dataset.book;
        const active = selected === name;
        if (active && button.classList.contains('wbv-shelf-book')) {
            const face = button.querySelector('.wbv-shelf-front');
            const html = bookFaceHtml(effectiveBookModel(name), {
                className: 'wbv-shelf-face', ...bookCoverOptions(name, slice),
            });
            if (renderedShelfFaces.get(face) !== html) {
                face.innerHTML = html;
                renderedShelfFaces.set(face, html);
            }
        }
        button.classList.toggle('is-active', active);
        button.classList.toggle('is-open', active && state.mode === 'grid' && state.gridOpenedBook === name);
        button.setAttribute('aria-pressed', String(active));
        if (!state.sorting) button.classList.remove('wbv-sort-source');
    }
}

function spineBookHtml(book, slice) {
    const height = 108 + (hashString(book.name) % 42);
    const model = effectiveBookModel(book.name);
    const palette = paletteOf(book.name, slice);
    const pinned = state.pinnedBooks.includes(book.name);
    return `<button class="wbv-shelf-book" type="button" data-book="${esc(book.name)}"
        style="--h:${height}px;--wbv-face-width:${height * bookFrameShape(model) * (model.solid?.scale ?? 1)}px;--wbv-c:${spineColor(book.name, slice)};--wbv-c2:${spineDeep(book.name, slice)};--wbv-spine-ink:${palette.ink}"
        title="${esc(book.name)}${pinned ? ' · 已置顶' : ''}" aria-label="${esc(book.name)}${pinned ? ' · 已置顶' : ''}">
        <span class="wbv-spine" aria-hidden="true">
            ${pinned ? '<span class="wbv-spine-pin">顶</span>' : ''}
            ${sideDotHtml(book.name, 'wbv-spine-dot')}
            <span class="wbv-spine-title">${esc(book.name)}</span>
        </span>
        <span class="wbv-shelf-front" aria-hidden="true"></span>
    </button>`;
}

function sideDotHtml(name, position) {
    const stateClass = usageIsOn(bindingsFor(name)) ? 'on' : 'off';
    return `<span class="wbv-side-dot ${position} ${stateClass}" aria-hidden="true"></span>`;
}

function gridBookHtml(book, slice) {
    const face = bookFaceHtml(effectiveBookModel(book.name), { className: 'wbv-face', ...bookCoverOptions(book.name, slice) });
    const enabled = usageIsOn(bindingsFor(book.name));
    const status = enabled ? '开启' : '未开启';
    const pinned = state.pinnedBooks.includes(book.name);
    return `<button class="wbv-bookcard" type="button" data-book="${esc(book.name)}"
        title="${esc(book.name)}${pinned ? ' · 已置顶' : ''}" aria-label="${esc(book.name)} · ${status}${pinned ? ' · 已置顶' : ''}">
        ${face}
        <span class="wbv-book-caption">
            <span class="wbv-book-label">${esc(book.name)}</span>
            ${pinned ? '<span class="wbv-card-pin" aria-hidden="true">已置顶</span>' : ''}
            <span class="wbv-status wbv-status-readonly ${enabled ? 'on' : 'off'}">
                <span class="wbv-dot" aria-hidden="true"></span><span>${status}</span>
            </span>
        </span>
    </button>`;
}

function detailHtml(slice) {
    const name = state.selected;
    if (!name) return '';

    const cover = coverOf(name);
    const binding = bindingsFor(name);
    const summary = describeBindings(binding);
    const count = countEntries(state.selectedData);
    const tags = groupsOfBook(name);
    const custom = Object.hasOwn(state.spines, name) || Boolean(customCoverColor(name));
    const ownModel = independentBookModel(name);
    const face = bookFaceHtml(effectiveBookModel(name), { className: 'wbv-mini', ...bookCoverOptions(name, slice) });

    return `<div class="wbv-detail">
        ${face}
        <div class="wbv-detail-body">
            <div class="wbv-detail-name">${esc(name)}</div>
            <div class="wbv-detail-meta">
                <span class="wbv-binding-modes" title="灯亮表示全局开启，或在当前聊天中绑定为角色书／聊天书">
                    <span class="wbv-dot ${usageIsOn(binding) ? 'on' : 'off'}" aria-hidden="true"></span>
                    <span>${esc(summary.modes)}</span>
                </span>
                <span>·</span>
                <span>${state.selectedLoading ? '读取中...' : count === null ? '暂无内容' : `${count} 条目`}</span>
                ${!state.selectedLoading ? `<span>·</span><span data-metric-book="${esc(name)}" title="仅统计已启用条目的已保存正文，不是当前对话实际注入量">${esc(bookTokenLabel(name))}</span>` : ''}
            </div>
            ${summary.characters || summary.chat ? `<div class="wbv-binding-details">
                ${summary.characters ? `<div>${esc(summary.characters)}</div>` : ''}
                ${summary.chat ? `<div>${esc(summary.chat)}</div>` : ''}
            </div>` : ''}
            ${tags.length ? `<div class="wbv-detail-tags">${tags.map((group) => `<span class="wbv-tag">${esc(group)}</span>`).join('')}</div>` : ''}
            <div class="wbv-detail-actions">
                <button class="wbv-btn" type="button" data-act="cover">设置封面</button>
                <button class="wbv-btn" type="button" data-act="book-color" aria-haspopup="dialog">书本配色</button>
                <button class="wbv-btn ${custom ? '' : 'is-on'}" type="button" data-act="follow-theme"
                    ${custom ? '' : 'disabled'} title="清除书脊和封面的自定义颜色，不移除封面图片">跟随主题</button>
                ${cover ? '<button class="wbv-btn" type="button" data-act="remove-cover">移除封面</button>' : ''}
                <button class="wbv-btn ${ownModel ? 'is-on' : ''}" type="button" data-act="independent-book-model"
                    aria-haspopup="dialog" title="${ownModel ? `当前：${esc(ownModel.name)}` : '当前跟随全局书模'}">独立书模</button>
                <button class="wbv-btn" type="button" data-act="cover-editor" aria-haspopup="dialog">封面编辑</button>
                <button class="wbv-btn primary" type="button" data-act="read">进入阅读</button>
            </div>
            <div class="wbv-detail-actions">
                <button class="wbv-btn" type="button" data-act="rename">重命名</button>
                <button class="wbv-btn" type="button" data-act="duplicate">复制</button>
                <button class="wbv-btn" type="button" data-act="delete">删除</button>
            </div>
        </div>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* 书架排序：点选与长按拖拽                                            */
/* ------------------------------------------------------------------ */

let shelfDrag = null;
const shelfSortMotion = new Map();

function shelfDragEnabled() {
    return state.sorting && state.shelfEditEffect === 'drag' && state.sortMode !== 'pin';
}

function showShelfEditSettings() {
    if (!state.sorting) return;
    finishShelfDrag({ redraw: true });
    const { body, close } = openModal(`
        <form>
            <h3>书架编辑设置</h3>
            <p>选择一种排序方式，保存后下次进入「编辑排序」会直接使用。</p>
            <div class="wbv-shelf-edit-options" role="radiogroup" aria-label="书架排序效果">
                <label><input type="radio" name="wbv-edit-effect" value="drag"><span><strong>拖拽效果</strong><small>长按书籍后拖动，其他书依次让位；拖到书架左右边缘并停留即可自动翻层。</small></span></label>
                <label><input type="radio" name="wbv-edit-effect" value="click"><span><strong>点击效果</strong><small>使用「书籍对换」「插书前」或「插书后」按钮，再点选书籍。</small></span></label>
            </div>
            <p data-role="prompt-error" role="alert" hidden></p>
            <div class="wbv-modal-actions">
                <button type="button" data-role="shelf-edit-cancel">取消</button>
                <button type="submit" class="primary">保存</button>
            </div>
        </form>
    `);
    const form = body.querySelector('form');
    const current = form.querySelector(`[value="${state.shelfEditEffect}"]`);
    current.checked = true;
    current.focus({ preventScroll: true });
    form.querySelector('[data-role="shelf-edit-cancel"]').addEventListener('click', close);
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const choice = form.querySelector('input:checked')?.value;
        if (choice !== 'drag' && choice !== 'click') return;
        if (!writeSetting('shelfEditEffect', choice)) {
            const error = form.querySelector('[data-role="prompt-error"]');
            error.textContent = '设置未保存，请检查浏览器存储后重试。';
            error.hidden = false;
            return;
        }
        if (choice !== state.shelfEditEffect) {
            state.shelfEditEffect = choice;
            state.sortMode = null;
            clearSortSelection();
            renderSortControls();
        }
        close();
        toast('已保存书架编辑设置');
    });
}

function shelfDragContext() {
    return JSON.stringify([shelfSession, state.mode, pageSize(), state.query, state.activeGroup, state.shelfGroup, state.chatOnly]);
}

function shelfDragIsCurrent(drag, list = currentList()) {
    return shelfIsActive() && shelfDragEnabled() && !state.reader.open
        && drag.context === shelfDragContext() && drag.original.length === list.length
        && drag.original.every(({ name }, i) => name === list[i].name
            && drag.pinnedNames.has(name) === state.pinnedBooks.includes(name));
}

function shelfSortRects() {
    return new Map([...refs.shelfContent.querySelectorAll('[data-book]')]
        .map((book) => [book.dataset.book, book.getBoundingClientRect()]));
}

function cancelShelfSortMotion() {
    for (const animation of shelfSortMotion.values()) animation.cancel();
    shelfSortMotion.clear();
}

// 用实际起点和新布局之间的距离动画化，不保留用于翻层或让位的旧 DOM。
function animateShelfSort({ positions, direction, source }) {
    cancelShelfSortMotion();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let incoming = 0;
    for (const book of refs.shelfContent.querySelectorAll('[data-book]')) {
        if (book.classList.contains('wbv-drag-slot') || !book.animate) continue;
        const name = book.dataset.book;
        const previous = positions?.get(name);
        const rect = book.getBoundingClientRect();
        const x = previous ? previous.left - rect.left : direction ? direction * 28 : 0;
        const y = previous ? previous.top - rect.top : 0;
        if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
        const animation = book.animate([
            { transform: `translate3d(${x}px, ${y}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
        ], {
            duration: name === source ? 200 : 215,
            delay: direction ? Math.min(incoming++, 6) * 12 : 0,
            easing: 'cubic-bezier(0.22, 0.75, 0.3, 1)',
            fill: 'backwards',
        });
        shelfSortMotion.set(book, animation);
        animation.onfinish = () => { if (shelfSortMotion.get(book) === animation) shelfSortMotion.delete(book); };
    }
}

function shelfSlotRect(book) {
    const { left, right, top, bottom } = book.getBoundingClientRect();
    if (!shelfSortMotion.has(book)) return { left, right, top, bottom };
    // 以最终槽位判定落点，不用还在补位的书的动画坐标，避免来回抖动。
    const transform = getComputedStyle(book).transform;
    if (transform === 'none') return { left, right, top, bottom };
    const { m41: x, m42: y } = new DOMMatrixReadOnly(transform);
    return { left: left - x, right: right - x, top: top - y, bottom: bottom - y };
}

function shelfDragEdge({ x, y }) {
    const { left, right, top, bottom, width } = refs.shelfContent.getBoundingClientRect();
    if (width < 64 || bottom <= top || y < top || y > bottom) return 0;
    const reach = clamp(width * 0.08, 24, 42);
    const outside = 20;
    if (x >= left - outside && x <= left + reach) return -1;
    if (x <= right + outside && x >= right - reach) return 1;
    return 0;
}

function shelfDragCanFlip(direction) {
    return direction < 0 ? !refs.pagePrev.disabled : direction > 0 && !refs.pageNext.disabled;
}

function shelfDragUsesEdge(drag) {
    const edge = shelfDragEdge(drag);
    return edge !== 0 && (shelfDragCanFlip(edge) || edge === drag.flippedEdge);
}

function shelfDragTarget(drag) {
    const { x, y } = drag;
    const hit = document.elementFromPoint(x, y);
    const row = hit?.closest('.wbv-shelf-row, .wbv-grid');
    if (!row || !refs.shelfContent.contains(row)) return null;
    const slots = drag.slots ??= [...row.querySelectorAll('[data-book]')].map((book, index) => {
        const rect = shelfSlotRect(book);
        return { name: book.dataset.book, index: state.page * pageSize() + index, rect, middle: (rect.left + rect.right) / 2 };
    });
    if (!slots.length) return null;
    const distanceY = ({ rect }) => Math.max(rect.top - y, y - rect.bottom, 0);
    const nearestRow = state.mode === 'grid'
        ? slots.reduce((best, slot) => distanceY(slot) < distanceY(best) ? slot : best) : null;
    const candidates = nearestRow ? slots.filter(({ rect }) => Math.abs(rect.top - nearestRow.rect.top) < 2) : [...slots];
    candidates.sort((a, b) => a.middle - b.middle);
    const nearest = candidates.reduce((best, slot) => Math.abs(slot.middle - x) < Math.abs(best.middle - x) ? slot : best);
    if (drag.pinnedNames.has(nearest.name) !== drag.pinned) return null;
    // 同一层的命中线固定，不跟着让位动画跑。跨层时以进入该层时的布局重设。
    return nearest.index;
}

function moveShelfDragPreview(drag, to) {
    const from = drag.preview.findIndex(({ name }) => name === drag.name);
    if (from === to) return;
    const positions = shelfSortRects();
    drag.preview.splice(to, 0, drag.preview.splice(from, 1)[0]);
    renderShelf({ positions });
}

function paintShelfDragGhost(drag) {
    drag.ghost.style.transform = `translate3d(${drag.x - drag.grabX}px, ${drag.y - drag.grabY}px, 0)`;
}

function clearShelfDragPage(drag) {
    clearTimeout(drag.flipTimer);
    drag.flipDirection = 0;
    refs.shelfContent.removeAttribute('data-drag-edge');
}

function trackShelfDragPage(drag) {
    const edge = shelfDragEdge(drag);
    if (edge !== drag.flippedEdge) drag.flippedEdge = 0;
    const direction = shelfDragCanFlip(edge) ? edge : 0;
    if (direction !== drag.flipDirection) {
        clearShelfDragPage(drag);
        if (direction) {
            drag.flipDirection = direction;
            refs.shelfContent.dataset.dragEdge = direction < 0 ? 'left' : 'right';
            const flip = () => {
                if (shelfDrag !== drag || direction !== drag.flipDirection) return;
                if (shelfDragEdge(drag) !== direction || !shelfDragCanFlip(direction)) {
                    clearShelfDragPage(drag);
                    return;
                }
                drag.flippedEdge = direction;
                drag.slots = null;
                setShelfPage(state.page + direction, direction);
                if (shelfDrag !== drag) return;
                if (shelfDragCanFlip(direction)) drag.flipTimer = setTimeout(flip, 690);
                else clearShelfDragPage(drag);
            };
            drag.flipTimer = setTimeout(flip, 440);
        }
    }
    return direction !== 0 || (edge !== 0 && edge === drag.flippedEdge);
}

function liftShelfDrag(drag) {
    if (shelfDrag !== drag || !drag.button.isConnected || !shelfDragIsCurrent(drag)) return finishShelfDrag();
    try {
        refs.shelfContent.setPointerCapture(drag.id);
    } catch {
        return finishShelfDrag();
    }
    const rect = drag.button.getBoundingClientRect();
    drag.grabX = clamp(drag.startX - rect.left, 0, rect.width);
    drag.grabY = clamp(drag.startY - rect.top, 0, rect.height);
    const ghost = document.createElement('div');
    ghost.className = `wbv-drag-ghost ${state.mode === 'grid' ? 'wbv-bookcard' : 'wbv-shelf-book'}`;
    ghost.style.cssText = drag.button.style.cssText;
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    for (const child of drag.button.children) ghost.appendChild(child.cloneNode(true));
    // SVG 书模的图案使用 ID 引用；预览不能和原件共用同名 ID。
    const ids = new Map([...ghost.querySelectorAll('[id]')].map((node) => [node.id, `${node.id}-drag-preview`]));
    for (const node of ghost.querySelectorAll('*')) {
        for (const attr of [...node.attributes]) {
            if (attr.name === 'id' && ids.has(attr.value)) node.id = ids.get(attr.value);
            else if (attr.value.includes('url(#') || attr.name === 'href' || attr.name === 'xlink:href') {
                const value = attr.value.replace(/#([^\s)]+)/g, (match, id) => ids.has(id) ? `#${ids.get(id)}` : match);
                if (value !== attr.value) node.setAttribute(attr.name, value);
            }
        }
    }
    drag.ghost = ghost;
    root.classList.add('wbv-dragging');
    paintShelfDragGhost(drag);
    ensurePortal().appendChild(ghost);
    renderSortControls();
}

function startShelfDrag(event) {
    if (!shelfDragEnabled() || shelfDrag || !event.isPrimary || event.button !== 0 || dismissPanelDialog) return;
    const button = event.target.closest('[data-book]');
    if (!button || !refs.shelfContent.contains(button)) return;
    const name = button.dataset.book;
    const pinned = state.pinnedBooks.includes(name);
    if (!pinned && state.shelfGroup === 'recent') return;
    const list = currentList();
    const pinnedNames = new Set(state.pinnedBooks);
    if (!list.some((book) => book.name !== name && pinnedNames.has(book.name) === pinned)) return;
    const drag = {
        id: event.pointerId, button, name, pinned, pinnedNames, original: list, preview: [...list],
        x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY,
        context: shelfDragContext(), controller: new AbortController(),
        flipDirection: 0, flippedEdge: 0,
    };
    shelfDrag = drag;
    const { signal } = drag.controller;
    const onMove = (move) => {
        if (move.pointerId !== drag.id) return;
        drag.x = move.clientX;
        drag.y = move.clientY;
        if (!drag.ghost) {
            if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > 9) finishShelfDrag();
            return;
        }
        move.preventDefault();
        if (drag.frame) return;
        drag.frame = requestAnimationFrame(() => {
            drag.frame = 0;
            paintShelfDragGhost(drag);
            if (trackShelfDragPage(drag)) return;
            const target = shelfDragTarget(drag);
            drag.lastHit = { x: drag.x, y: drag.y, page: state.page, accepted: target !== null };
            if (target !== null) moveShelfDragPreview(drag, target);
        });
    };
    const onUp = (up) => {
        if (up.pointerId !== drag.id) return;
        if (!drag.ghost) return finishShelfDrag();
        up.preventDefault();
        drag.x = up.clientX;
        drag.y = up.clientY;
        paintShelfDragGhost(drag);
        let accepted = false;
        if (shelfDragIsCurrent(drag) && !shelfDragUsesEdge(drag)) {
            const last = drag.lastHit;
            // 松手坐标没变时沿用已画出的落点，不用换位后的坐标再算一次。
            if (last?.page === state.page && last.x === drag.x && last.y === drag.y) {
                accepted = last.accepted;
            } else {
                const target = shelfDragTarget(drag);
                accepted = target !== null;
                if (accepted) moveShelfDragPreview(drag, target);
            }
        }
        const changed = accepted && drag.preview.some(({ name: bookName }, i) => bookName !== drag.original[i].name);
        if (changed) saveSortedSlots(drag.preview.filter(({ name: bookName }) => drag.pinnedNames.has(bookName) === pinned), pinned);
        finishShelfDrag({ redraw: true, animate: true });
        if (changed) {
            [...refs.shelfContent.querySelectorAll('[data-book]')].find((book) => book.dataset.book === name)?.focus({ preventScroll: true });
            toast('已移动书籍');
        }
    };
    const cancel = () => finishShelfDrag({ redraw: true });
    window.addEventListener('pointermove', onMove, { signal, passive: false });
    window.addEventListener('pointerup', onUp, { signal, capture: true });
    window.addEventListener('pointercancel', (cancelEvent) => { if (cancelEvent.pointerId === drag.id) cancel(); }, { signal });
    refs.shelfContent.addEventListener('lostpointercapture', (lost) => {
        if (lost.target === refs.shelfContent && lost.pointerId === drag.id) cancel();
    }, { signal });
    window.addEventListener('keydown', (key) => {
        if (key.key !== 'Escape') return;
        key.preventDefault();
        key.stopPropagation();
        cancel();
    }, { signal, capture: true });
    window.addEventListener('blur', cancel, { signal });
    window.addEventListener('resize', cancel, { signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); }, { signal });
    drag.pressTimer = setTimeout(() => liftShelfDrag(drag), 320);
}

function finishShelfDrag({ redraw = false, animate = false } = {}) {
    const drag = shelfDrag;
    if (!drag) return;
    shelfDrag = null;
    clearTimeout(drag.pressTimer);
    clearShelfDragPage(drag);
    cancelAnimationFrame(drag.frame || 0);
    drag.controller.abort();
    if (refs.shelfContent.hasPointerCapture(drag.id)) refs.shelfContent.releasePointerCapture(drag.id);
    if (!drag.ghost) return;
    const positions = animate ? shelfSortRects().set(drag.name, drag.ghost.getBoundingClientRect()) : null;
    drag.ghost.remove();
    root.classList.remove('wbv-dragging');
    cancelShelfSortMotion();
    for (const book of refs.shelfContent.querySelectorAll('.wbv-shelf-book')) {
        book.style.setProperty('--w', `${spineWidth(bookTokenMetrics.get(book.dataset.book))}px`);
    }
    if (redraw) renderShelf(positions && { positions, source: drag.name });
}

function clearSortSelection() {
    state.sortSource = null;
}

function watchShelfCapacity() {
    if (stopShelfCapacityWatch || !state.sorting || state.mode !== 'shelf') return;
    const update = () => updateShelfCapacity();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(refs.shelfContent);
    window.addEventListener('resize', update);
    stopShelfCapacityWatch = () => {
        observer?.disconnect();
        window.removeEventListener('resize', update);
        stopShelfCapacityWatch = null;
        state.shelfCapacity = null;
    };
}

function toggleSortMode() {
    finishShelfDrag({ redraw: true });
    cancelShelfSortMotion();
    if (state.sorting && state.orderDirty) {
        state.bookOrder = state.books.map((book) => book.name);
        if (!saveShelfOrder()) {
            toast('顺序未保存，请检查浏览器存储后重试');
            return false;
        }
        state.orderDirty = false;
        toast('已保存书架顺序');
    }
    state.sorting = !state.sorting;
    state.sortMode = null;
    clearSortSelection();
    renderShelf();
    return true;
}

function renderSortControls(list = currentList()) {
    const dragEnabled = shelfDragEnabled();
    const draggedName = shelfDrag?.ghost ? shelfDrag.name : null;
    root.classList.toggle('wbv-sorting', state.sorting);
    root.classList.toggle('wbv-drag-sort', dragEnabled);
    refs.sortButton.textContent = state.sorting ? '完成排序' : '编辑排序';
    refs.sortButton.setAttribute('aria-pressed', String(state.sorting));
    refs.sortButton.classList.toggle('active', state.sorting);
    refs.sortTools.hidden = !state.sorting;
    const showCapacity = state.sorting && state.mode === 'shelf';
    refs.shelfBookCount.hidden = !showCapacity;
    if (showCapacity) {
        watchShelfCapacity();
        updateShelfCapacity();
    } else {
        stopShelfCapacityWatch?.();
    }
    if (!state.sorting) return;

    // 翻层不清空选择；如果当前筛选已看不到被选书籍，丢弃失效的选择。
    if (state.sortSource !== null && !list.some((book) => book.name === state.sortSource)) clearSortSelection();
    const { sortMode: mode, sortSource: source } = state;
    for (const button of refs.sortModeButtons) {
        const isPin = button.dataset.mode === 'pin';
        const active = button.dataset.mode === mode;
        button.hidden = state.shelfEditEffect === 'drag' && !isPin;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    }
    refs.sortSelection.hidden = source === null;

    let hint;
    if (dragEnabled && list.length < 2) hint = '当前列表至少需要两本书才能排序。';
    else if (dragEnabled && state.shelfGroup === 'recent') hint = '最近编辑按保存时间显示；这里只能长按拖动置顶书。';
    else if (dragEnabled) hint = '长按书籍再拖动，停在书架左右边缘可翻层。置顶书与普通书各自排序。';
    else if (!mode) hint = '先选择排序方式。';
    else if (mode === 'pin') hint = state.shelfEditEffect === 'drag'
        ? '点书切换置顶；再点「置顶」可回到拖拽。完成排序后保存。'
        : '点书置顶，再点一次取消。可置顶多本，完成排序后保存。';
    else if (list.length < 2) hint = '当前列表至少需要两本书才能排序。';
    else if (source === null && state.shelfGroup === 'recent') hint = '最近编辑按保存时间显示；这里只能调整置顶书的先后。';
    else if (source === null) hint = mode === 'swap' ? '点选第一本书。置顶书与普通书各自排序。' : '点选要移动的书。置顶书与普通书各自排序。';
    else if (mode === 'swap') hint = `已选「${source}」，再点另一本书进行对换，可翻层选择。`;
    else hint = `已选「${source}」，再点一本参照书，将其插到参照书${mode === 'before' ? '前面' : '后面'}。可翻层选择。`;
    if (refs.sortHint.textContent !== hint) refs.sortHint.textContent = hint;

    for (const book of refs.shelfZone.querySelectorAll('[data-book]')) {
        const isSource = book.dataset.book === source;
        const canDrag = dragEnabled && (state.shelfGroup !== 'recent' || state.pinnedBooks.includes(book.dataset.book));
        book.classList.toggle('wbv-sort-source', isSource);
        book.classList.toggle('wbv-drag-ready', canDrag);
        book.classList.toggle('wbv-drag-slot', book.dataset.book === draggedName);
        book.setAttribute('aria-pressed', String(mode === 'pin' ? state.pinnedBooks.includes(book.dataset.book) : isSource));
    }
}

function setSortMode(mode) {
    if (!state.sorting || !['swap', 'after', 'before', 'pin'].includes(mode)) return;
    if (state.shelfEditEffect === 'drag') {
        if (mode !== 'pin') return;
        if (state.sortMode === 'pin') mode = null;
    }
    if (state.sortMode === mode) return;
    finishShelfDrag({ redraw: true });
    state.sortMode = mode;
    clearSortSelection();
    renderSortControls();
}

function chooseSortBook(name) {
    if (shelfDragEnabled()) return;
    const list = currentList();
    if (!state.sortMode || !list.some((book) => book.name === name)) return;
    const pinned = state.pinnedBooks.includes(name);
    if (state.sortMode === 'pin') {
        state.pinnedBooks = pinned ? state.pinnedBooks.filter((book) => book !== name) : [...state.pinnedBooks, name];
        state.orderDirty = true;
        renderShelf();
        const focusBook = [...refs.shelfZone.querySelectorAll('[data-book]')].find((book) => book.dataset.book === name);
        (focusBook ?? refs.sortHint).focus({ preventScroll: true });
        toast(pinned ? `已取消置顶「${name}」` : `已置顶「${name}」`);
        return;
    }
    if (list.length < 2) return;
    if (!pinned && state.shelfGroup === 'recent') return toast('普通书按编辑时间排列，请切换到其他分组调整书架顺序');
    if (state.sortSource !== null && state.pinnedBooks.includes(state.sortSource) !== pinned) {
        return toast('置顶书只能和置顶书排序，普通书只能和普通书排序');
    }
    if (state.sortSource === null) {
        state.sortSource = name;
    } else if (state.sortSource === name) {
        clearSortSelection();
    } else {
        applySortOrder(name, list);
        return;
    }
    renderSortControls(list);
}

// 只重排当前筛选结果占用的槽位，不移动搜索、分组或聊天筛选以外的书。
function saveSortedSlots(list, pinned) {
    const visible = new Set(list.map((book) => book.name));
    let i = 0;
    if (pinned) {
        state.pinnedBooks = state.pinnedBooks.map((name) => visible.has(name) ? list[i++].name : name);
    } else {
        state.books = state.books.map((book) => visible.has(book.name) ? list[i++] : book);
        state.bookOrder = state.books.map((book) => book.name);
    }
    state.orderDirty = true;
}

function applySortOrder(targetName, visibleBooks) {
    const { sortMode: position, sortSource: sourceName } = state;
    const pinned = state.pinnedBooks.includes(sourceName);
    const list = visibleBooks.filter(({ name }) => state.pinnedBooks.includes(name) === pinned);
    const from = list.findIndex((book) => book.name === sourceName);
    const to = list.findIndex((book) => book.name === targetName);
    if (from < 0 || to < 0 || from === to) return;

    if (position === 'swap') {
        [list[from], list[to]] = [list[to], list[from]];
    } else {
        const index = to - Number(from < to) + Number(position === 'after');
        if (index === from) {
            clearSortSelection();
            renderSortControls(list);
            [...refs.sortModeButtons].find((button) => button.dataset.mode === position)?.focus({ preventScroll: true });
            toast('书籍已在所选位置，顺序未改变');
            return;
        }
        list.splice(index, 0, list.splice(from, 1)[0]);
    }

    saveSortedSlots(list, pinned);
    clearSortSelection();
    // 保持在用户刚才浏览的层；边界插入可能让书落到紧邻的一层。
    renderShelf();
    const booksOnPage = [...refs.shelfZone.querySelectorAll('[data-book]')];
    const focusBook = booksOnPage.find((book) => book.dataset.book === sourceName)
        ?? booksOnPage.find((book) => book.dataset.book === targetName);
    (focusBook ?? refs.sortButton).focus({ preventScroll: true });
    toast(position === 'swap' ? '已对换两本书' : `已插到参照书${position === 'before' ? '前面' : '后面'}`);
}

/* ------------------------------------------------------------------ */
/* 渲染：阅读目录                                                      */
/* ------------------------------------------------------------------ */

function renderReader() {
    if (!shelfIsActive()) return;
    if (scope) {
        scope.classList.toggle('wbv-reading', state.reader.open);
    }
    if (!state.reader.open) {
        return;
    }
    renderReaderHead();
    renderTocGroups();
    renderTocList();
}

function renderReaderHead() {
    const name = state.reader.name || state.selected;
    if (!name) return;
    const summary = describeBindings(bindingsFor(name));
    const data = state.reader.data;
    const count = countEntries(data);

    if (refs.readerMini) {
        refs.readerMini.innerHTML = bookFaceHtml(effectiveBookModel(name), bookCoverOptions(name));
    }
    if (refs.readerTitle) {
        refs.readerTitle.textContent = name;
    }
    if (refs.readerName) {
        refs.readerName.title = name;
    }
    if (refs.readerMeta) {
        const parts = [summary.modes];
        if (state.reader.loading) parts.push('读取中...');
        else {
            rememberBookMetrics(name, data);
            if (count !== null) parts.push(`${count} 条目`);
        }
        refs.readerMeta.textContent = parts.join(' · ');
        if (!state.reader.loading) {
            const tokenInfo = document.createElement('span');
            tokenInfo.dataset.metricBook = name;
            tokenInfo.title = '仅统计已启用条目的已保存正文，不是当前对话实际注入量';
            tokenInfo.textContent = bookTokenLabel(name);
            refs.readerMeta.append(' · ', tokenInfo);
            queueBookMetrics();
        }
        if (refs.readerName) {
            refs.readerName.title = [name, ...parts, summary.characters, summary.chat].filter(Boolean).join('\n');
        }
    }
}

function entryTitle(entry) {
    return String(entry.comment || '').trim()
        || (Array.isArray(entry.key) && entry.key.length ? entry.key.join(' / ') : '')
        || `条目 ${entry.uid}`;
}

function renderTocGroups(preferredFavoriteFolder) {
    if (!refs.tocGroups) return;
    if (state.reader.batchMode === 'favorite') {
        const library = readEntryFavorites();
        const counts = new Map();
        for (const item of library.items) counts.set(item.folder, (counts.get(item.folder) ?? 0) + 1);
        refs.tocGroups.innerHTML = [...favoriteFolders(library).map((folder) =>
            `<button class="wbv-toc-group wbv-favorite-folder" type="button" data-act="favorite-open" data-folder="${esc(folder)}" aria-haspopup="dialog">${esc(folder || DEFAULT_FAVORITE_FOLDER)} <small>${counts.get(folder) ?? 0}</small></button>`),
        '<button class="wbv-toc-group wbv-favorite-folder" type="button" data-act="favorite-folder-manage" aria-haspopup="dialog">管理文件夹</button>'].join('');
        const target = refs.favoriteTarget;
        const previous = target.value;
        const next = preferredFavoriteFolder ?? previous;
        target.replaceChildren(...favoriteFolders(library).map((folder) => new Option(folder || DEFAULT_FAVORITE_FOLDER, folder)));
        target.value = library.folders.includes(next) ? next : '';
        if (target.value !== previous) refs.favoriteEntry.value = '';
        renderFavoriteEntryOptions(library);
        updateBatchControls();
        return;
    }
    const name = state.reader.name;
    const { groups } = entryGroupsOf(name);
    if (state.reader.group && !groups.includes(state.reader.group)) state.reader.group = null;
    const chips = [
        `<button class="wbv-toc-group ${state.reader.group ? '' : 'active'}" type="button" data-act="toc-group" data-group="">全部</button>`,
        ...groups.map((group) => `<button class="wbv-toc-group ${state.reader.group === group ? 'active' : ''}" type="button" data-act="toc-group" data-group="${esc(group)}">${esc(group)}</button>`),
    ];
    refs.tocGroups.innerHTML = chips.join('');
}

function renderTocList() {
    if (!refs.tocList) return;
    snapshotDirtyEditors();
    // 搜索、开关等操作会重绘目录；仅记住仍打开的条目的「更多设置」状态。
    refs.tocList.querySelectorAll('.wbv-entry-editor').forEach((card) => {
        const uid = card.dataset.uid;
        if (state.reader.openUids.includes(uid) && card.querySelector('.wbv-ef-more')?.open) {
            state.reader.advancedUids.add(uid);
        } else {
            state.reader.advancedUids.delete(uid);
        }
    });
    const name = state.reader.name;
    const data = state.reader.data;
    if (!name) {
        refs.tocList.innerHTML = '<div class="wbv-reader-empty">还没有选择书籍</div>';
        updateBatchControls(0);
        return;
    }
    if (state.reader.loading) {
        refs.tocList.innerHTML = '<div class="wbv-reader-empty">正在翻页...</div>';
        updateBatchControls(0);
        return;
    }
    if (!data || !data.entries) {
        refs.tocList.innerHTML = '<div class="wbv-reader-empty">这本书还没有条目。点下方「添加新条目」开始写第一页。</div>';
        updateBatchControls(0);
        return;
    }

    const query = state.reader.query.trim().toLowerCase();
    const groupFilter = state.reader.batchMode === 'favorite' ? null : state.reader.group;
    const groupMap = entryGroupsOf(name).members;
    const starred = new Set(readEntryFavorites().items
        .filter((item) => item.sourceBook === name && item.sourcePresent)
        .map((item) => item.sourceUid));

    const entries = Object.values(data.entries)
        .filter((entry) => entry && typeof entry === 'object')
        .map((entry) => ({
            uid: entry.uid,
            comment: entry.comment || '',
            key: Array.isArray(entry.key) ? entry.key : [],
            keysecondary: Array.isArray(entry.keysecondary) ? entry.keysecondary : [],
            content: entry.content || '',
            constant: Boolean(entry.constant),
            vectorized: Boolean(entry.vectorized),
            disable: Boolean(entry.disable),
            order: Number(entry.order || 0),
            displayIndex: Number(entry.displayIndex ?? entry.uid ?? 0),
            raw: entry,
        }))
        .filter((entry) => {
            if (groupFilter && !groupMap[entry.uid]?.includes(groupFilter)) return false;
            if (!query) return true;
            const haystack = [entry.comment, entry.key.join(' '), entry.keysecondary.join(' '), entry.content].join(' ').toLowerCase();
            return haystack.includes(query);
        })
        .sort((a, b) => (b.order - a.order) || (a.displayIndex - b.displayIndex));

    const enabled = entries.filter((entry) => !entry.disable);
    const disabled = entries.filter((entry) => entry.disable);

    if (isSelectingEntries()) {
        // 搜索或分组变化后，不再对筛选结果之外的条目执行批量操作。
        const visibleUids = new Set(entries.map((entry) => String(entry.uid)));
        for (const uid of state.reader.batchUids) {
            if (!visibleUids.has(uid)) state.reader.batchUids.delete(uid);
        }
    }
    updateBatchControls(entries.length);

    if (!entries.length) {
        refs.tocList.innerHTML = `<div class="wbv-reader-empty">${query ? '没有找到匹配的条目' : groupFilter ? '这个分组还没有条目' : '这本书还没有条目'}</div>`;
        return;
    }

    const openUids = state.reader.batchMode ? [] : state.reader.openUids;
    const section = (title, list, hint, open) => {
        if (!list.length) return '';
        return `<details class="wbv-toc-section" ${open ? 'open' : ''}>
            <summary>${title} <b>${list.length}</b><span class="wbv-toc-hint">${hint}</span></summary>
            ${list.map((entry) => tocRowHtml(entry, groupMap, starred.has(String(entry.uid)))
                + (openUids.includes(String(entry.uid)) ? entryEditorHtml(entry.raw) : '')).join('')}
        </details>`;
    };

    refs.tocList.innerHTML = [
        section('已开启', enabled, state.reader.batchMode ? '' : '点击条目就地展开编辑', true),
        section('未开启', disabled, state.reader.batchMode ? '' : '点右侧开关可启用', true),
    ].join('');

    restoreDirtyEditors();
    refreshEntryTokenBadges();
    for (const textarea of refs.tocList.querySelectorAll('textarea[data-field="content"]')) {
        bindContentEditor(textarea);
    }
}

function isSelectingEntries() {
    return ['select', 'copy', 'favorite'].includes(state.reader.batchMode);
}

function resetBatchMode() {
    state.reader.batchMode = null;
    state.reader.batchUids.clear();
    refs.replaceFind.value = '';
    refs.replaceValue.value = '';
    refs.replaceTitles.checked = false;
    refs.replaceResult.textContent = '';
    refs.copyTarget.value = '';
    refs.favoriteTarget.value = '';
    refs.favoriteEntry.value = '';
}

function updateCopyTargets() {
    const names = state.books.map((book) => book.name).filter((name) => name !== state.reader.name);
    const select = refs.copyTarget;
    if (names.length !== select.options.length - 1 || names.some((name, index) => name !== select.options[index + 1].value)) {
        const previous = select.value;
        select.replaceChildren(new Option(names.length ? '请选择世界书' : '没有其他世界书', ''), ...names.map((name) => new Option(name, name)));
        select.options[0].disabled = true;
        select.value = names.includes(previous) ? previous : '';
    }
    return names.length > 0;
}

function updateBatchControls(total = refs.tocList.querySelectorAll('.wbv-toc-row').length) {
    const { batchMode, batchUids, loading, name } = state.reader;
    const busy = readerChanges.has(name) || otherReaderWrites.has(name);
    refs.openbook.classList.toggle('is-batch-mode', Boolean(batchMode));
    const hasEntries = countEntries(state.reader.data) > 0;
    for (const button of refs.batchToggles) {
        const mode = button.dataset.mode;
        button.disabled = loading || busy || (mode === 'favorite' ? !state.reader.data : mode !== batchMode && !hasEntries);
        button.setAttribute('aria-expanded', String(mode === batchMode));
    }
    refs.batchTools.hidden = !isSelectingEntries();
    refs.batchActions.hidden = batchMode !== 'select';
    refs.favoriteActions.hidden = batchMode !== 'favorite';
    refs.favoriteTarget.disabled = loading || busy;
    refs.favoriteEntry.disabled = loading || busy || refs.favoriteEntry.options.length < 2;
    refs.favoriteSave.disabled = loading || busy || !batchUids.size;
    refs.favoriteInsert.disabled = refs.favoriteEntry.disabled || !refs.favoriteEntry.value;
    refs.batchCount.textContent = busy && isSelectingEntries() ? '正在保存…' : `已选 ${batchUids.size} 项`;
    refs.batchAll.checked = total > 0 && batchUids.size === total;
    refs.batchAll.indeterminate = batchUids.size > 0 && batchUids.size < total;
    refs.batchAll.disabled = loading || busy || total === 0;
    for (const button of refs.batchButtons) button.disabled = loading || busy || !batchUids.size;
    refs.replaceTools.hidden = batchMode !== 'replace';
    refs.replaceFind.disabled = refs.replaceValue.disabled = refs.replaceTitles.disabled = loading || busy;
    refs.replaceApply.disabled = refs.replaceCount.disabled = loading || busy || !refs.replaceFind.value;
    refs.copyTools.hidden = batchMode !== 'copy';
    const hasTarget = batchMode === 'copy' && updateCopyTargets();
    refs.copyTarget.disabled = loading || busy || !hasTarget;
    refs.copyApply.disabled = refs.copyTarget.disabled || !refs.copyTarget.value || !batchUids.size;
    refs.moveApply.disabled = refs.copyApply.disabled;
    refs.copyHint.textContent = hasTarget ? '保留原顺序' : '请先创建或导入另一本世界书';
}

function syncBatchChecks() {
    const checks = refs.tocList.querySelectorAll('[data-role="batch-entry"]');
    for (const input of checks) {
        input.checked = state.reader.batchUids.has(input.dataset.uid);
        input.disabled = readerChanges.has(state.reader.name);
        input.closest('.wbv-toc-row').classList.toggle('is-batch-selected', input.checked);
    }
    updateBatchControls(checks.length);
}

/**
 * 目录重绘保护：重绘前把脏卡片里的输入收集成补丁，重绘后再灌回去。
 * 否则任何一次 renderTocList（搜索、开关、刷新）都会吞掉用户没保存的输入。
 */
function snapshotDirtyEditors() {
    refs.tocList?.querySelectorAll('.wbv-entry-editor.is-dirty').forEach((card) => {
        state.reader.drafts.set(card.dataset.uid, collectEntryPatch(card));
    });
}

const dirtyFieldsByEditor = new WeakMap();

function applyPatchToCard(card, patch) {
    for (const [key, value] of Object.entries(patch)) {
        const field = key === 'disable' ? '__enabled' : key;
        const input = card.querySelector(`[data-field="${field}"]`);
        if (!input) continue;
        if (input.type === 'checkbox') {
            input.checked = field === '__enabled' ? !value : Boolean(value);
            input.closest('.wbv-ef-chip')?.classList.toggle('is-on', input.checked);
        } else {
            input.value = Array.isArray(value) ? value.join(', ') : value ?? '';
        }
    }
    syncEntryDepthFields(card);
    dirtyFieldsByEditor.set(card, new Set(Object.keys(patch)));
    card.classList.add('is-dirty');
}

/** 属性选择器转义（不依赖 CSS.escape，老 WebView 也能用） */
function attrSel(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function restoreDirtyEditors() {
    if (!refs.tocList) return;
    for (const [uid, patch] of state.reader.drafts) {
        const card = refs.tocList.querySelector(`.wbv-entry-editor[data-uid="${attrSel(uid)}"]`);
        if (card) applyPatchToCard(card, patch);
    }
}

function tocRowHtml(entry, groupMap, starred) {
    const off = entry.disable ? 'is-off' : '';
    const opened = state.reader.openUids.includes(String(entry.uid));
    const title = entryTitle(entry);
    const keys = entry.key.slice(0, 4).map((key) => `#${key}`).join('  ');
    const groups = groupMap[entry.uid] || [];
    // 条目归属多个组时也只显示统一按钮文案，具体归属在点开分组选择器后查看。
    const groupLabel = '分组';
    const [symbol, strategy] = entry.constant ? ['🔵', '蓝灯 · 常驻'] : entry.vectorized ? ['🔗', '向量检索'] : ['🟢', '绿灯 · 关键词'];
    const nextLight = entry.constant ? '绿灯' : '蓝灯';
    const main = `<span class="wbv-toc-main">
        <span class="wbv-toc-text">
            <span class="wbv-toc-name">${starred ? '<span class="wbv-favorite-star" role="img" aria-label="已收藏的原条目" title="已收藏的原条目"></span> ' : ''}${esc(title)}</span>
            <span class="wbv-toc-keys">${esc(keys || '未设置关键词')}</span>
        </span>
    </span>`;
    if (isSelectingEntries()) {
        const selected = state.reader.batchUids.has(String(entry.uid));
        const busy = readerChanges.has(state.reader.name);
        return `<div class="wbv-toc-row ${off} ${selected ? 'is-batch-selected' : ''}">
            ${entryTokenButton(entry, title)}
            <label class="wbv-toc-check"><input type="checkbox" data-role="batch-entry" data-uid="${esc(entry.uid)}" aria-label="选择 ${esc(title)}" ${selected ? 'checked' : ''} ${busy ? 'disabled' : ''}>${main}</label>
            <span class="wbv-toc-light" role="img" aria-label="${strategy}" title="${strategy}">${symbol}</span>
        </div>`;
    }
    return `<div class="wbv-toc-row ${off} ${opened ? 'is-open' : ''}" data-act="toggle-editor" data-uid="${esc(entry.uid)}" role="button" tabindex="0" title="点击就地展开编辑">
        ${entryTokenButton(entry, title)}
        ${main}
        <button class="wbv-toc-light" type="button" data-act="toggle-light" data-uid="${esc(entry.uid)}" title="${strategy}；点击切换为${nextLight}" aria-label="${esc(`${title}：${strategy}；点击切换为${nextLight}`)}">${symbol}</button>
        <button class="wbv-toc-switch" type="button" data-act="toggle-entry" data-uid="${esc(entry.uid)}" title="${entry.disable ? '启用条目' : '关闭条目'}" aria-label="切换条目"></button>
        <button class="wbv-toc-tag ${groups.length ? 'has-tag' : ''}" type="button" data-act="entry-group" data-uid="${esc(entry.uid)}" aria-haspopup="dialog" aria-label="选择条目分组" title="${esc(groups.length ? groups.join('、') : '选择条目分组')}">${esc(groupLabel)}</button>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* 条目就地编辑器（完整字段，彻底替代原版条目表单）                     */
/* ------------------------------------------------------------------ */

const POSITION_OPTIONS = [
    [0, '角色定义之前'],
    [1, '角色定义之后'],
    [2, '作者注释 · 顶部'],
    [3, '作者注释 · 底部'],
    [4, '按深度插入 (@D)'],
    [5, '示例消息 · 顶部'],
    [6, '示例消息 · 底部'],
];

const ROLE_OPTIONS = [
    [0, '系统'],
    [1, '用户'],
    [2, 'AI'],
];

const LOGIC_OPTIONS = [
    [0, '与任一 (AND ANY)'],
    [3, '与全部 (AND ALL)'],
    [1, '非全部 (NOT ALL)'],
    [2, '非任一 (NOT ANY)'],
];

function selectOptions(options, current) {
    return options
        .map(([value, label]) => `<option value="${value}" ${Number(current ?? 0) === value ? 'selected' : ''}>${label}</option>`)
        .join('');
}

function keysText(list) {
    return Array.isArray(list) ? list.join(', ') : '';
}

/** 开关小胶囊：field 是 data-field 名，checked 决定是否点亮 */
function switchChip(field, label, checked, title = '') {
    return `<label class="wbv-ef-chip ${checked ? 'is-on' : ''}" ${title ? `title="${esc(title)}"` : ''}>
        <input type="checkbox" data-field="${field}" ${checked ? 'checked' : ''}>
        <span>${esc(label)}</span>
    </label>`;
}

/** 数字/文本小输入格 */
function fieldCell(label, field, value, { type = 'text', min, max, placeholder = '', depthOnly = false, hidden = false } = {}) {
    const bounds = `${min !== undefined ? ` min="${min}"` : ''}${max !== undefined ? ` max="${max}"` : ''}`;
    return `<label class="wbv-ef"${depthOnly ? ' data-depth-only' : ''}${hidden ? ' hidden' : ''}>
        <span>${esc(label)}</span>
        <input type="${type}" data-field="${field}" value="${esc(value ?? '')}"${bounds} placeholder="${esc(placeholder)}">
    </label>`;
}

function syncEntryDepthFields(card) {
    const atDepth = card.querySelector('[data-field="position"]').value === '4';
    card.querySelector('.wbv-ef-placement').classList.toggle('is-depth', atDepth);
    card.querySelectorAll('[data-depth-only]').forEach((field) => { field.hidden = !atDepth; });
}

function entryEditorHtml(entry) {
    const uid = entry.uid;
    const num = (value, fallback = '') => (value === undefined || value === null ? fallback : value);
    const atDepth = Number(entry.position) === 4;
    // 原版展开编辑器会把 data-for 拼进 jQuery 的 ID 选择器。
    const contentId = `wbv-content-${Array.from(String(uid), (char) => char.codePointAt(0).toString(16)).join('-')}`;

    return `<div class="wbv-entry-editor" data-uid="${esc(uid)}">
        <div class="wbv-ef-heading">
            ${fieldCell('标题 / 备注', 'comment', entry.comment || '', { placeholder: '这条设定叫什么' })}
            <div class="wbv-ef-quick-switches">
                ${switchChip('constant', '常驻', Boolean(entry.constant), '常驻条目始终注入')}
                ${switchChip('__enabled', '启用', !entry.disable, '保存后应用条目启用状态')}
            </div>
        </div>
        <div class="wbv-ef-placement ${atDepth ? 'is-depth' : ''}">
            <label class="wbv-ef">
                <span>插入位置</span>
                <select data-field="position">${selectOptions(POSITION_OPTIONS, entry.position)}</select>
            </label>
            ${fieldCell('@D 深度', 'depth', num(entry.depth, 4), { type: 'number', min: 0, depthOnly: true, hidden: !atDepth })}
            <label class="wbv-ef" data-depth-only ${atDepth ? '' : 'hidden'}>
                <span>@D 角色</span>
                <select data-field="role">${selectOptions(ROLE_OPTIONS, entry.role)}</select>
            </label>
        </div>
        <div class="wbv-ef-grid">
            ${fieldCell('插入顺序', 'order', num(entry.order, 100), { type: 'number' })}
            ${fieldCell('触发概率 %', 'probability', num(entry.probability, 100), { type: 'number', min: 0, max: 100 })}
        </div>
        ${fieldCell('主关键词', 'key', keysText(entry.key), { placeholder: '逗号分隔列表' })}
        <div class="wbv-ef">
            <div class="wbv-ef-content-head">
                <label for="${contentId}">内容</label>
                <small>UID: ${esc(uid)}</small>
                <small>Tokens: <span data-role="content-tokens">…</span></small>
                <button class="wbv-batch-toggle wbv-ef-expand editor_maximize" type="button" data-for="${contentId}" title="展开编辑正文" aria-label="展开编辑正文" ${ui.preview ? 'disabled' : ''}><i class="fa-solid fa-maximize" aria-hidden="true"></i> 展开</button>
            </div>
            <textarea id="${contentId}" data-field="content" data-macros rows="7" placeholder="这条设定的正文">
${esc(entry.content || '')}</textarea>
        </div>
        <details class="wbv-ef-more" ${state.reader.advancedUids.has(String(uid)) ? 'open' : ''}>
            <summary>更多设置</summary>
            <div class="wbv-ef-more-body">
                <div class="wbv-ef-grid">
                    ${fieldCell('次要关键词', 'keysecondary', keysText(entry.keysecondary), { placeholder: '逗号分隔列表' })}
                    <label class="wbv-ef">
                        <span>次要关键词逻辑</span>
                        <select data-field="selectiveLogic">${selectOptions(LOGIC_OPTIONS, entry.selectiveLogic)}</select>
                    </label>
                    ${fieldCell('扫描深度', 'scanDepth', num(entry.scanDepth), { type: 'number', min: 0, placeholder: '跟随全局' })}
                    ${fieldCell('分组', 'group', entry.group || '')}
                    ${fieldCell('分组权重', 'groupWeight', num(entry.groupWeight, 100), { type: 'number' })}
                    ${fieldCell('自动化 ID', 'automation_id', entry.automation_id || '')}
                    ${fieldCell('Sticky', 'sticky', num(entry.sticky, 0), { type: 'number', min: 0 })}
                    ${fieldCell('Cooldown', 'cooldown', num(entry.cooldown, 0), { type: 'number', min: 0 })}
                    ${fieldCell('Delay', 'delay', num(entry.delay, 0), { type: 'number', min: 0 })}
                </div>
                <div class="wbv-ef-switches">
                    ${switchChip('selective', '选择性 🟢', Boolean(entry.selective), '需要次要关键词配合触发')}
                    ${switchChip('vectorized', '向量检索 🔗', Boolean(entry.vectorized))}
                    ${switchChip('caseSensitive', '大小写敏感', Boolean(entry.caseSensitive))}
                    ${switchChip('matchWholeWords', '全词匹配', Boolean(entry.matchWholeWords))}
                    ${switchChip('useGroupScoring', '分组评分', Boolean(entry.useGroupScoring))}
                    ${switchChip('preventRecursion', '防递归', Boolean(entry.preventRecursion), '本条目激活的内容不再触发其他条目')}
                    ${switchChip('excludeRecursion', '排除递归', Boolean(entry.excludeRecursion), '本条目不被其他条目的内容触发')}
                    ${switchChip('delayUntilRecursion', '延迟到递归', Boolean(entry.delayUntilRecursion))}
                </div>
            </div>
        </details>
        <span class="wbv-ef-dirty-hint">有未保存的修改</span>
        <div class="wbv-ef-actions">
            ${adapter.getEntryVersions ? `<button class="wbv-btn" type="button" data-act="entry-history" data-uid="${esc(uid)}" aria-haspopup="dialog">历史版本</button>` : ''}
            <button class="wbv-btn danger" type="button" data-act="delete-entry" data-uid="${esc(uid)}">删除条目</button>
            <button class="wbv-btn primary" type="button" data-act="save-entry" data-uid="${esc(uid)}">保存</button>
        </div>
    </div>`;
}

/** 从一张展开的编辑卡片里收集所有字段，拼成写回世界书的补丁 */
function collectEntryPatch(card) {
    const get = (field) => card.querySelector(`[data-field="${field}"]`);
    const text = (field) => get(field)?.value ?? '';
    const num = (field, fallback) => {
        const raw = get(field)?.value;
        if (raw === '' || raw === undefined) return fallback;
        const value = Number(raw);
        return Number.isFinite(value) ? value : fallback;
    };
    const checked = (field) => Boolean(get(field)?.checked);
    const keys = (field) => text(field).split(/[,，]/).map((item) => item.trim()).filter(Boolean);

    const values = {
        comment: text('comment'),
        key: keys('key'),
        keysecondary: keys('keysecondary'),
        selectiveLogic: num('selectiveLogic', 0),
        content: text('content'),
        order: num('order', 100),
        position: num('position', 0),
        depth: num('depth', 4),
        role: num('role', 0),
        probability: clamp(num('probability', 100), 0, 100),
        scanDepth: num('scanDepth', null),
        group: text('group').trim(),
        groupWeight: num('groupWeight', 100),
        automation_id: text('automation_id').trim(),
        sticky: num('sticky', 0),
        cooldown: num('cooldown', 0),
        delay: num('delay', 0),
        disable: !checked('__enabled'),
        constant: checked('constant'),
        selective: checked('selective'),
        vectorized: checked('vectorized'),
        caseSensitive: checked('caseSensitive'),
        matchWholeWords: checked('matchWholeWords'),
        useGroupScoring: checked('useGroupScoring'),
        preventRecursion: checked('preventRecursion'),
        excludeRecursion: checked('excludeRecursion'),
        delayUntilRecursion: checked('delayUntilRecursion'),
    };
    // 未编辑的设置不写回，保留宿主的默认值（例如 null 表示跟随全局）。
    const dirty = dirtyFieldsByEditor.get(card) || [];
    return Object.fromEntries([...dirty].map((key) => [key, values[key]]));
}

/* ------------------------------------------------------------------ */
/* 交互                                                                */
/* ------------------------------------------------------------------ */

async function onRootClick(event) {
    if (dismissPanelDialog) {
        event.preventDefault();
        event.stopPropagation();
        return;
    }
    const actionEl = event.target.closest('[data-act]');
    if (actionEl) {
        const action = actionEl.dataset.act;
        event.preventDefault();
        event.stopPropagation();
        try {
            await handleAction(action, actionEl);
        } catch (error) {
            console.error('[WBV] 操作失败', action, error);
            toast('操作失败，请重试');
        }
        return;
    }

    const bookEl = event.target.closest('[data-book]');
    if (bookEl && refs.shelfZone.contains(bookEl)) {
        if (state.sorting) {
            event.preventDefault();
            event.stopPropagation();
            chooseSortBook(bookEl.dataset.book);
        } else if (state.selected === bookEl.dataset.book) {
            clearBookSelection();
            renderTop();
            renderShelf();
        } else {
            await selectBook(bookEl.dataset.book);
        }
    }
}

function entryTokenButton(entry, title) {
    const open = state.reader.tokenUids.has(String(entry.uid));
    return `<button class="wbv-toc-token" type="button" data-act="entry-tokens" data-uid="${esc(entry.uid)}"
        aria-expanded="${open}" aria-label="${esc(`${title}：显示或隐藏正文 Token`)}" title="查看已保存正文的 Token">
        <span class="wbv-toc-dot" aria-hidden="true"></span>
        <span data-role="entry-token-value" role="status" ${open ? '' : 'hidden'}></span>
    </button>`;
}

const badgeRequests = new WeakMap();

function paintEntryTokenBadge(button) {
    const badge = button.querySelector('[data-role="entry-token-value"]');
    const open = state.reader.tokenUids.has(button.dataset.uid);
    button.setAttribute('aria-expanded', String(open));
    badge.hidden = !open;
    const request = {};
    badgeRequests.set(button, request);
    badge.textContent = '';
    if (!open) return;
    badge.textContent = '…';
    const entry = state.reader.data?.entries?.[button.dataset.uid];
    const text = typeof entry?.content === 'string' ? entry.content : '';
    void savedTokenCount(text).then((count) => {
        if (!button.isConnected || badgeRequests.get(button) !== request) return;
        badge.textContent = count === null ? '不可用' : `${count.toLocaleString('zh-CN')} Token`;
    });
}

function refreshEntryTokenBadges() {
    for (const button of refs.tocList?.querySelectorAll('[data-act="entry-tokens"]') || []) {
        if (state.reader.tokenUids.has(button.dataset.uid)) paintEntryTokenBadge(button);
    }
}

const tokenCounts = new WeakMap();

function updateContentTokens(textarea) {
    const counter = textarea.closest('.wbv-entry-editor')?.querySelector('[data-role="content-tokens"]');
    if (!counter) return;
    clearTimeout(tokenCounts.get(textarea));
    tokenCounts.delete(textarea);
    const value = textarea.value;
    counter.textContent = value ? '…' : '0';
    if (!value) return;
    if (!adapter.countTokens) {
        counter.textContent = '—';
        return;
    }
    const timer = setTimeout(async () => {
        if (!counter.isConnected) return;
        let result;
        try {
            result = await adapter.countTokens(value);
        } catch (error) {
            console.warn('[WBV] 计算条目 Token 失败', error);
        }
        if (counter.isConnected && tokenCounts.get(textarea) === timer) {
            counter.textContent = Number.isFinite(result) ? String(result) : '—';
        }
    }, 300);
    tokenCounts.set(textarea, timer);
}

function bindContentEditor(textarea) {
    updateContentTokens(textarea);
    if (ui.preview) return;
    const session = state.reader.session;
    const uid = textarea.closest('.wbv-entry-editor').dataset.uid;
    // 原版弹窗用 jQuery.trigger('input') 回填，不会触发 addEventListener。
    globalThis.jQuery?.(textarea).on('input.wbv', (event) => {
        if (event.originalEvent || !state.reader.open || state.reader.session !== session) return;
        const current = document.getElementById(textarea.id);
        if (current) {
            current.value = textarea.value;
            current.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (state.reader.data?.entries?.[uid]) {
            state.reader.drafts.set(uid, { ...state.reader.drafts.get(uid), content: textarea.value });
        }
    });
}

/** 编辑卡片里的输入有改动：标脏 + 同步开关胶囊的点亮态 */
function markEditorDirty(target) {
    const card = target.closest?.('.wbv-entry-editor');
    const field = target.dataset.field;
    if (!card || !field) return;
    const dirty = dirtyFieldsByEditor.get(card) || new Set();
    dirty.add(field === '__enabled' ? 'disable' : field);
    dirtyFieldsByEditor.set(card, dirty);
    card.classList.add('is-dirty');
    if (field === 'position') syncEntryDepthFields(card);
    if (target.type === 'checkbox') {
        target.closest('.wbv-ef-chip')?.classList.toggle('is-on', target.checked);
    }
}

function onRootInput(event) {
    markEditorDirty(event.target);
    const role = event.target.dataset.role;
    if (event.target.dataset.field === 'content') updateContentTokens(event.target);
    if (['replace-find', 'replace-value', 'replace-titles'].includes(role)) {
        refs.replaceResult.textContent = '';
        updateBatchControls();
    } else if (role === 'shelf-search') {
        clearSortSelection();
        state.query = event.target.value;
        state.page = 0;
        queueChatBookSearch();
        renderShelf();
    } else if (role === 'toc-search') {
        state.reader.query = event.target.value;
        renderTocList();
    }
}

function onRootChange(event) {
    markEditorDirty(event.target);
    const role = event.target.dataset.role;
    if (role === 'batch-entry' || role === 'batch-all') {
        if (!isSelectingEntries() || state.reader.loading || readerChanges.has(state.reader.name)) return;
        const { batchUids } = state.reader;
        if (role === 'batch-all') {
            batchUids.clear();
            if (event.target.checked) {
                for (const input of refs.tocList.querySelectorAll('[data-role="batch-entry"]')) batchUids.add(input.dataset.uid);
            }
        } else if (event.target.checked) {
            batchUids.add(event.target.dataset.uid);
        } else {
            batchUids.delete(event.target.dataset.uid);
        }
        syncBatchChecks();
    } else if (role === 'favorite-target') {
        refs.favoriteEntry.value = '';
        renderFavoriteEntryOptions();
        updateBatchControls();
    } else if (role === 'copy-target' || role === 'favorite-entry') {
        updateBatchControls();
    } else if (role === 'cover-file') {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) handleCoverFile(file);
    } else if (role === 'import-file') {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) runBookManagement('importBook', file).catch((error) => {
            console.error('[WBV] 导入失败', error);
            if (shelfIsActive()) toast(error instanceof ImportReviewError ? error.message : '导入失败，请重试');
        });
    }
}

let bookManagementBusy = false;
let bindingWrites = 0;

async function runBindingWrite(operation) {
    bindingWrites++;
    try {
        await operation();
    } finally {
        bindingWrites--;
    }
}

function placeImportedBook(name) {
    const book = state.books.find((item) => item.name === name);
    if (!book) return;
    const others = state.books.filter((item) => item.name !== name);
    state.books = importShelfPosition() === 'start' ? [book, ...others] : [...others, book];
    state.bookOrder = state.books.map((item) => item.name);
    // 若正在手动排序，不提前提交原有的未保存调整。
    if (!state.orderDirty && !saveShelfOrder()) toast('世界书已导入，但书架顺序未能保存');
    if (state.query) {
        state.query = '';
        refs.shelfSearch.value = '';
        cancelChatBookSearch();
    }
    if (state.chatOnly) state.chatOnly = false;
    if (state.activeGroup || !bookIsInScope(name)) setGroupFilter(state.groupKind);
    renderToolbar();
}

async function runBookManagement(operation, target) {
    if (!shelfIsActive() || bookManagementBusy || !adapter[operation]) return;
    bookManagementBusy = true;
    const currentAdapter = adapter;
    const session = shelfSession;
    const importing = operation === 'importBook';
    const importButton = root.querySelector('[data-act="import"]');
    if (importButton) importButton.disabled = true;
    const isCurrent = () => shelfIsActive() && session === shelfSession && adapter === currentAdapter;
    try {
        const name = await currentAdapter[operation](target);
        if (!isCurrent() || (importing && !name)) return;
        if (importing) bookTokenMetrics.delete(name.name);
        await refreshBooks({ loadSelected: importing });
        if (!isCurrent()) return;
        const newName = importing ? name.name : name;
        if (newName && state.books.some((book) => book.name === newName)) {
            if (importing && name.isNew) placeImportedBook(newName);
            if (state.shelfGroup && !bookIsInScope(newName)) setGroupFilter(state.groupKind);
            if (state.activeGroup && !state.groups[state.activeGroup]?.includes(newName)) setGroupFilter(state.groupKind);
            await selectBook(newName);
        }
    } finally {
        state.pendingRename = null;
        bookManagementBusy = false;
        if (importButton) importButton.disabled = false;
    }
}

async function handleAction(action, el) {
    const uid = el.dataset.uid;
    const group = el.dataset.group ?? '';

    switch (action) {
        case 'close-panel':
            closePanel();
            return;
        case 'toggle-global':
            await runBindingWrite(toggleGlobal);
            return;
        case 'toggle-character':
            await runBindingWrite(toggleCharacterBook);
            return;
        case 'toggle-chat':
            await runBindingWrite(toggleChatBook);
            return;
        case 'prev': {
            const list = currentList();
            if (!list.length) return;
            const index = list.findIndex((book) => book.name === state.selected);
            const target = list[index < 0 ? list.length - 1 : (index - 1 + list.length) % list.length];
            await selectBook(target.name);
            return;
        }
        case 'next': {
            const list = currentList();
            if (!list.length) return;
            const index = list.findIndex((book) => book.name === state.selected);
            const target = list[(index + 1) % list.length];
            await selectBook(target.name);
            return;
        }
        case 'sort':
            toggleSortMode();
            return;
        case 'shelf-edit-settings':
            showShelfEditSettings();
            return;
        case 'shelf-book-count':
            await changeShelfBookCount();
            return;
        case 'sort-mode':
            setSortMode(el.dataset.mode);
            return;
        case 'sort-clear':
            if (!state.sorting) return;
            clearSortSelection();
            renderSortControls();
            [...refs.sortModeButtons].find((button) => button.dataset.mode === state.sortMode)?.focus({ preventScroll: true });
            return;
        case 'book-model':
            chooseBookModel();
            return;
        case 'independent-book-model':
            if (!state.selected) return;
            chooseBookModel(state.selected);
            return;
        case 'page-prev':
            setShelfPage(state.page - 1);
            return;
        case 'page-next':
            setShelfPage(state.page + 1);
            return;
        case 'page-jump':
            jumpToShelfPage();
            return;
        case 'clear-search':
            clearSortSelection();
            state.query = '';
            cancelChatBookSearch();
            if (refs.shelfSearch) refs.shelfSearch.value = '';
            state.page = state.selected ? pageOfBook(state.selected) : 0;
            renderShelf();
            return;
        case 'mode':
            state.mode = state.mode === 'grid' ? 'shelf' : 'grid';
            state.gridOpenedBook = null;
            writeSetting('mode', state.mode);
            state.page = 0;
            renderToolbar();
            renderShelf();
            return;
        case 'original':
            enterOriginalMode();
            return;
        case 'create':
            await runBookManagement('createBook');
            return;
        case 'import':
            refs.importFile.click();
            return;
        case 'export':
            if (!state.selected) return toast('先选一本书');
            await adapter.exportBook?.(state.selected);
            return;
        case 'manage-book-groups':
            if (state.showGroups && state.groupKind === 'personal') openGroupManager('book', state.selected);
            return;
        case 'view-groups':
            state.showGroups = !state.showGroups;
            setGroupFilter();
            return;
        case 'chat-books':
            refreshBindingStatus({ toggleChatFilter: true });
            return;
        case 'filter-kind':
            setGroupFilter(group || null, state.groupKind === group ? (state.activeGroup ?? state.shelfGroup) : null);
            return;
        case 'filter-group':
            if (Object.hasOwn(state.groups, group)) setGroupFilter('personal', group);
            return;
        case 'filter-shelf-group':
            if (SHELF_GROUPS.has(group)) setGroupFilter('shelf', group);
            return;
        case 'read':
            if (!state.selected) return;
            await enterReader(state.selected);
            return;
        case 'back':
            if (!readerChanges.has(state.reader.name) && !otherReaderWrites.has(state.reader.name)) exitReader();
            return;
        case 'reader-refresh':
            if (!readerChanges.has(state.reader.name) && !otherReaderWrites.has(state.reader.name) && !state.reader.loading) await refreshReader();
            return;
        case 'batch-toggle': {
            if (el.disabled) return;
            const mode = el.dataset.mode;
            const next = state.reader.batchMode === mode ? null : mode;
            resetBatchMode();
            state.reader.batchMode = next;
            renderTocGroups();
            renderTocList();
            if (next === 'replace') refs.replaceFind.focus({ preventScroll: true });
            return;
        }
        case 'favorite-save':
            if (!el.disabled && state.reader.batchMode === 'favorite') await saveSelectedFavorites();
            return;
        case 'favorite-insert':
            if (!el.disabled && state.reader.batchMode === 'favorite') await insertSelectedFavorite();
            return;
        case 'favorite-folder-manage':
            if (state.reader.batchMode === 'favorite') openFavoriteFolderManager();
            return;
        case 'favorite-open':
            if (state.reader.batchMode === 'favorite') openFavoriteFolder(el.dataset.folder);
            return;
        case 'batch-apply':
            if (state.reader.batchMode === 'select') await applyReaderChange([...state.reader.batchUids], el.dataset.change, { batch: true });
            return;
        case 'replace-count':
        case 'replace-apply':
            if (!el.disabled && state.reader.batchMode === 'replace') await replaceReaderText(action === 'replace-count');
            return;
        case 'copy-apply':
            if (!el.disabled && state.reader.batchMode === 'copy') await copyReaderEntries();
            return;
        case 'move-apply':
            if (!el.disabled && state.reader.batchMode === 'copy') await moveReaderEntries();
            return;
        case 'toggle-light': {
            const entry = state.reader.data?.entries?.[uid];
            if (entry && !state.reader.batchMode) await applyReaderChange([uid], entry.constant ? 'green' : 'blue');
            return;
        }
        case 'entry-tokens': {
            if (uid === undefined) return;
            const expanded = state.reader.tokenUids;
            if (expanded.has(uid)) expanded.delete(uid);
            else expanded.add(uid);
            paintEntryTokenBadge(el);
            return;
        }
        case 'toggle-editor': {
            if (uid === undefined) return;
            const list = state.reader.openUids;
            const index = list.indexOf(uid);
            if (index >= 0) list.splice(index, 1);
            else list.push(uid);
            renderTocList();
            if (index < 0) {
                root.querySelector(`.wbv-entry-editor[data-uid="${attrSel(uid)}"]`)
                    ?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
            }
            return;
        }
        case 'entry-history':
            await openEntryHistory(uid);
            return;
        case 'save-entry':
            await runOtherReaderWrite(() => saveEntryFromCard(uid, el));
            return;
        case 'delete-entry':
            await runOtherReaderWrite(() => deleteEntryFromCard(uid));
            return;
        case 'toggle-entry':
            await runOtherReaderWrite(() => toggleEntry(uid));
            return;
        case 'entry-group':
            if (state.reader.name && state.reader.data?.entries?.[uid]) openEntryGroupPicker(state.reader.name, uid);
            return;
        case 'manage-entry-groups':
            if (state.reader.name) openGroupManager('entry', state.reader.name);
            return;
        case 'toc-group':
            state.reader.group = group || null;
            renderTocGroups();
            renderTocList();
            return;
        case 'new-entry':
            await runOtherReaderWrite(() => createReaderEntry(el));
            return;
        case 'book-color': {
            const name = state.selected;
            if (!name) return;
            await editBookColor(name, el);
            return;
        }
        case 'cover-editor':
            openSelectedCoverEditor();
            return;
        case 'cover':
            if (!state.selected) return;
            refs.coverFile?.click();
            return;
        case 'remove-cover': {
            const name = state.selected;
            if (!name) return;
            if (coverLibrary?.has(name)) {
                const accepted = await confirmDialog({ title: '移除本书封面',
                    text: '这会清除本书的封面设计和旧封面，不会删除素材库里的图片或字体。', confirm: '移除', danger: true });
                if (!accepted || !shelfIsActive() || !state.books.some((book) => book.name === name)) return;
                // 空设计会隐藏旧封面，即使浏览器阻止同步清理旧存储，也不会让旧图重新出现。
                await coverLibrary.save(name, { background: null, layers: [] }, null);
            }
            if (Object.hasOwn(state.covers, name)) {
                const covers = { __proto__: null, ...state.covers };
                delete covers[name];
                if (writeJson(KEYS.covers, covers)) state.covers = covers;
                else if (!coverLibrary?.has(name)) { toast('未能移除封面，请检查浏览器存储'); return; }
            }
            if (state.colors[name]) state.colors[name].locked = false;
            writeJson(KEYS.colors, state.colors);
            if (!shelfIsActive()) return;
            updateCardCoverSettings();
            renderShelf();
            if (state.reader.open) renderReaderHead();
            toast('封面已移除');
            return;
        }
        case 'follow-theme':
        case 'unlock': {
            if (!state.selected) return;
            delete state.spines[state.selected];
            if (Object.hasOwn(state.colors, state.selected)) {
                state.colors[state.selected].locked = false;
                delete state.colors[state.selected].coverColor;
            }
            writeJson(KEYS.spines, state.spines);
            writeJson(KEYS.colors, state.colors);
            renderShelf();
            if (state.reader.open) renderReaderHead();
            toast('已恢复跟随主题');
            return;
        }
        case 'rename':
        case 'duplicate':
        case 'delete':
            if (!state.selected) return;
            await runBookManagement(`${action}Book`, state.selected);
            return;
        default:
            return;
    }
}

async function toggleGlobal() {
    const name = state.selected;
    if (!name) return;
    const mountedRoot = root;
    const next = !bindingsFor(name).global;
    let result;
    try {
        result = await adapter.setEnabled(name, next) ?? next;
    } catch (error) {
        console.error('[WBV] 切换全局启用失败', error);
        toast('切换失败，请重试');
        return;
    }
    if (!mountedRoot || root !== mountedRoot) return;
    if (ui?.preview) {
        const book = state.books.find((item) => item.name === name);
        if (book) book.enabled = Boolean(result);
    }
    refreshBindingStatus();
    if (Boolean(result) !== next) return toast('全局书状态未改变，请在原版设置中确认');
    toast(result ? `已设为全局书「${name}」` : `已取消全局书「${name}」`);
}

async function toggleCharacterBook() {
    const name = state.selected;
    if (!name || !state.hasCharacter) return;
    const mountedRoot = root;
    const next = !bindingsFor(name).currentCharacter;
    let result;
    try {
        result = await adapter.setCharacterBook?.(name, next);
    } catch (error) {
        console.error('[WBV] 切换角色书失败', error);
        toast(error?.message || '切换失败，请重试');
        return;
    }
    if (!mountedRoot || root !== mountedRoot) return;
    if (result == null) return toast('当前宿主不支持角色书绑定');
    refreshBindingStatus();
    if (Boolean(result) !== next) return toast('角色书状态未改变，请在原版设置中确认');
    toast(next ? `已把「${name}」绑定为当前窗口角色的角色书` : `已取消「${name}」和当前窗口角色的角色书绑定`);
}

async function toggleChatBook() {
    const name = state.selected;
    if (!name || !state.hasChat) return;
    const mountedRoot = root;
    const next = !Boolean(bindingsFor(name).chatName);
    let result;
    try {
        result = await adapter.setChatBook?.(name, next);
    } catch (error) {
        console.error('[WBV] 切换聊天书失败', error);
        toast(error?.message || '切换失败，请重试');
        return;
    }
    if (!mountedRoot || root !== mountedRoot) return;
    if (result == null) return toast('当前宿主不支持聊天书绑定');
    refreshBindingStatus();
    if (Boolean(result) !== next) return toast('聊天书状态未改变，请在原版设置中确认');
    toast(next ? `已把「${name}」绑定为当前窗口的聊天书` : `已取消「${name}」的聊天书绑定`);
}

/* ------------------------------------------------------------------ */
/* 阅读                                                                */
/* ------------------------------------------------------------------ */

const creatingEntries = new Set();
const readerChanges = new Set();
const otherReaderWrites = new Set();

async function runOtherReaderWrite(operation) {
    const name = state.reader.name;
    if (!name || state.reader.batchMode || readerChanges.has(name) || otherReaderWrites.has(name)) return;
    otherReaderWrites.add(name);
    updateBatchControls();
    try {
        await operation();
    } finally {
        otherReaderWrites.delete(name);
        if (root && state.reader.open && state.reader.name === name) {
            updateBatchControls(refs.tocList.querySelectorAll('.wbv-toc-row').length);
        }
    }
}

function planTextReplacement(data, find, value, includeTitles) {
    const entries = Object.entries(data.entries).filter(([, entry]) => entry && typeof entry === 'object');
    const fields = includeTitles ? ['content', 'comment'] : ['content'];
    const changes = [];
    let hits = 0;
    let matched = 0;
    for (const [uid, entry] of entries) {
        const before = {};
        const after = {};
        let entryHits = 0;
        for (const field of fields) {
            if (!find || typeof entry[field] !== 'string' || !entry[field].includes(find)) continue;
            const parts = entry[field].split(find);
            entryHits += parts.length - 1;
            if (find !== value) {
                before[field] = entry[field];
                after[field] = parts.join(value);
            }
        }
        if (entryHits) matched++;
        hits += entryHits;
        if (Object.keys(after).length) changes.push({ uid, before, after });
    }
    return { total: entries.length, matched, hits, changes };
}

function replacementSummary({ total, matched, hits }) {
    const rate = total ? Math.round(1000 * matched / total) / 10 : 0;
    return `命中 ${hits} 处 · ${matched}/${total} 个条目（${rate}%）`;
}

async function runBulkReaderTask(operation, errorMessage) {
    const { name, session, loading } = state.reader;
    if (!name || loading || readerChanges.has(name) || otherReaderWrites.has(name)) return;
    const mountedRoot = root;
    const isCurrent = () => root === mountedRoot && state.reader.open && state.reader.session === session;
    readerChanges.add(name);
    if (isSelectingEntries()) syncBatchChecks();
    else updateBatchControls();
    try {
        await operation({ name, isCurrent, currentAdapter: adapter });
    } catch (error) {
        console.error('[WBV] 目录批量操作失败', error);
        if (isCurrent()) toast(error instanceof EntryHistoryError ? error.message : errorMessage);
    } finally {
        readerChanges.delete(name);
        if (isCurrent()) {
            if (isSelectingEntries()) syncBatchChecks();
            else updateBatchControls();
        }
    }
}

async function replaceReaderText(countOnly) {
    if (!adapter.readBook || !adapter.replaceText) return toast('当前环境不支持批量替换');
    const find = refs.replaceFind.value;
    const value = refs.replaceValue.value;
    const includeTitles = refs.replaceTitles.checked;
    const session = state.reader.session;
    const status = refs.replaceResult;
    if (!find) return;
    await runBulkReaderTask(async ({ name, isCurrent, currentAdapter }) => {
        refs.replaceResult.textContent = '正在统计…';
        const data = await currentAdapter.readBook(name);
        if (!isCurrent()) return;
        const plan = planTextReplacement(data, find, value, includeTitles);
        const summary = replacementSummary(plan);
        refs.replaceResult.textContent = summary;
        if (countOnly || !plan.hits) return;
        if (!plan.changes.length) return toast('查找文字和替换文字相同，无需替换');
        const hasDraftConflict = () => {
            snapshotDirtyEditors();
            return plan.changes.some(({ uid, after }) => {
                const draft = state.reader.drafts.get(uid);
                return draft && Object.keys(after).some((field) => Object.hasOwn(draft, field));
            });
        };
        if (hasDraftConflict()) return toast('有命中字段尚未保存，请先保存条目再替换');
        const ok = await confirmDialog({
            title: '全部替换',
            text: `将在「${name}」的整本书内执行替换。${summary}${value ? '。' : '；替换为空将删除命中的文字。'}`,
            confirm: '全部替换',
        });
        if (!ok || !isCurrent()) return;
        if (hasDraftConflict()) return toast('有命中字段尚未保存，请先保存条目再替换');
        refs.replaceResult.textContent = '正在保存…';
        const saved = await currentAdapter.replaceText(name, { find, value, includeTitles, plan });
        if (!isCurrent()) return;
        if (!saved) {
            refs.replaceResult.textContent = '世界书在确认前发生了变化，请重新统计。';
            return;
        }
        state.reader.data = saved;
        if (state.selected === name) state.selectedData = saved;
        renderReader();
        renderShelf();
        refs.replaceResult.textContent = `已替换 ${plan.hits} 处 · ${plan.changes.length} 个条目`;
    }, '操作未完成，请刷新目录后重试');
    if (state.reader.session === session && status.isConnected && ['正在统计…', '正在保存…'].includes(status.textContent)) {
        status.textContent = '操作未完成，请刷新目录后重试。';
    }
}

const DEFAULT_FAVORITE_FOLDER = '默认文件夹';
let favoriteStorageCache = null;

function favoriteStorageKey() {
    return `wbv-entry-favorites-v1:${adapter?.getAccountHandle?.() || 'default-user'}`;
}

function readEntryFavorites() {
    const key = favoriteStorageKey();
    let raw = null;
    try { raw = globalThis.localStorage.getItem(key); } catch { /* 保存时会明确提示失败。 */ }
    if (favoriteStorageCache?.key === key && favoriteStorageCache.raw === raw) return favoriteStorageCache.library;
    let data;
    try { data = JSON.parse(raw); } catch { /* 忽略旧的损坏记录。 */ }
    const folders = [...new Set(Array.isArray(data?.folders) ? data.folders.filter((folder) => typeof folder === 'string' && folder) : [])];
    const items = Array.isArray(data?.items) ? data.items.filter((item) => item && typeof item.id === 'string'
        && typeof item.sourceBook === 'string' && typeof item.sourceUid === 'string' && item.entry && typeof item.entry === 'object')
        .map((item) => ({ ...item, folder: folders.includes(item.folder) ? item.folder : '' })) : [];
    const library = { folders, items };
    favoriteStorageCache = { key, raw, library };
    return library;
}

const favoriteFolders = (library) => ['', ...library.folders];

function saveEntryFavorites(library) {
    if (!writeJson(favoriteStorageKey(), library)) return false;
    favoriteStorageCache = null;
    return true;
}

function relinkFavoriteOrigins(book, { renameTo, removeUids } = {}) {
    const library = readEntryFavorites();
    let changed = false;
    const items = library.items.map((item) => {
        if (!item.sourcePresent || item.sourceBook !== book || (removeUids && !removeUids.has(item.sourceUid))) return item;
        changed = true;
        return renameTo ? { ...item, sourceBook: renameTo } : { ...item, sourcePresent: false };
    });
    if (changed && !saveEntryFavorites({ ...library, items })) toast('世界书已更新，但未能同步收藏星标');
}

function openFavoriteFolderManager() {
    const { session, name } = state.reader;
    if (state.reader.loading || readerChanges.has(name) || otherReaderWrites.has(name)) return;
    const isCurrent = () => state.reader.session === session && state.reader.batchMode === 'favorite';
    const { body, close, onDismiss } = openModal(`
        <header class="wbv-favorite-modal-head"><h3>管理收藏文件夹</h3>
            <button type="button" data-favorite-close aria-label="关闭文件夹管理" autofocus>×</button></header>
        <form class="wbv-favorite-manager-add">
            <input type="text" maxlength="40" aria-label="新文件夹名称" placeholder="输入新文件夹名称" autocomplete="off">
            <button type="submit">添加文件夹</button>
        </form>
        <div class="wbv-favorite-list" data-favorite-manager-list role="region" aria-label="现有收藏文件夹" tabindex="0"></div>
        <div class="wbv-favorite-manager-confirm" data-favorite-confirm hidden>
            <p data-favorite-confirm-text></p>
            <div><button type="button" data-favorite-cancel-delete>取消</button>
                <button type="button" data-favorite-confirm-delete>确认删除</button></div>
        </div>
        <p class="wbv-favorite-manager-status" role="status"></p>`, 'wbv-modal-favorites wbv-favorite-manager');
    const form = body.querySelector('form');
    const input = form.querySelector('input');
    const list = body.querySelector('[data-favorite-manager-list]');
    const status = body.querySelector('[role="status"]');
    const confirm = body.querySelector('[data-favorite-confirm]');
    const confirmText = body.querySelector('[data-favorite-confirm-text]');
    const cancelDelete = body.querySelector('[data-favorite-cancel-delete]');
    const confirmDelete = body.querySelector('[data-favorite-confirm-delete]');
    let pending = null;
    const render = () => {
        const library = readEntryFavorites();
        const counts = new Map();
        for (const item of library.items) counts.set(item.folder, (counts.get(item.folder) ?? 0) + 1);
        list.innerHTML = favoriteFolders(library).map((folder) => `<div class="wbv-favorite-manager-row">
            <span><strong>${esc(folder || DEFAULT_FAVORITE_FOLDER)}</strong> <small>${counts.get(folder) ?? 0} 项</small></span>
            ${folder ? `<button type="button" data-favorite-delete="${esc(folder)}" aria-label="删除文件夹：${esc(folder)}">删除</button>`
                : '<small>不可删除</small>'}
        </div>`).join('');
    };
    const clearPending = ({ restoreFocus = false } = {}) => {
        const previous = pending;
        pending = null;
        confirm.hidden = true;
        if (restoreFocus) [...list.querySelectorAll('[data-favorite-delete]')]
            .find((button) => button.dataset.favoriteDelete === previous)?.focus({ preventScroll: true });
    };
    const finish = () => {
        close();
        if (isCurrent()) refs.tocGroups.querySelector('[data-act="favorite-folder-manage"]')?.focus({ preventScroll: true });
    };
    onDismiss(finish);
    body.querySelector('[data-favorite-close]').addEventListener('click', finish);
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!isCurrent()) return;
        const folder = input.value.trim();
        const library = readEntryFavorites();
        if (!folder || folder.length > 40 || folder === DEFAULT_FAVORITE_FOLDER || library.folders.includes(folder)) {
            status.textContent = !folder ? '请输入文件夹名称' : folder.length > 40 ? '文件夹名称不能超过 40 个字符' : '已有同名文件夹';
            input.focus();
            return;
        }
        if (!saveEntryFavorites({ ...library, folders: [...library.folders, folder] })) {
            status.textContent = '文件夹未保存，请检查本机存储空间';
            return;
        }
        clearPending();
        render();
        list.scrollTop = list.scrollHeight;
        renderTocGroups(folder);
        input.value = '';
        input.focus({ preventScroll: true });
        status.textContent = `已添加「${folder}」`;
    });
    list.addEventListener('click', (event) => {
        const button = event.target.closest('[data-favorite-delete]');
        if (!button || !isCurrent()) return;
        pending = button.dataset.favoriteDelete;
        confirmText.textContent = `删除「${pending}」？其中的收藏将移到默认文件夹，不会被删除。`;
        status.textContent = '';
        confirm.hidden = false;
        cancelDelete.focus({ preventScroll: true });
    });
    cancelDelete.addEventListener('click', () => clearPending({ restoreFocus: true }));
    confirmDelete.addEventListener('click', () => {
        if (!pending || !isCurrent()) return;
        const folder = pending;
        const library = readEntryFavorites();
        if (!library.folders.includes(folder)) {
            clearPending();
            render();
            renderTocGroups();
            list.focus({ preventScroll: true });
            status.textContent = '该文件夹已经不存在';
            return;
        }
        let moved = 0;
        const items = library.items.map((item) => {
            if (item.folder !== folder) return item;
            moved++;
            return { ...item, folder: '' };
        });
        if (!saveEntryFavorites({ folders: library.folders.filter((item) => item !== folder), items })) {
            status.textContent = '删除未保存，请检查本机存储空间';
            return;
        }
        clearPending();
        render();
        renderTocGroups();
        list.focus({ preventScroll: true });
        status.textContent = `已删除「${folder}」${moved ? `，${moved} 项收藏已移到默认文件夹` : ''}`;
    });
    render();
}

async function saveSelectedFavorites() {
    const uids = [...state.reader.batchUids];
    const folder = refs.favoriteTarget.value;
    if (!uids.length) return;
    await runBulkReaderTask(async ({ name, isCurrent, currentAdapter }) => {
        snapshotDirtyEditors();
        if (uids.some((uid) => state.reader.drafts.has(uid))) return toast('所选条目有未保存的修改，请先保存再收藏');
        const book = await (currentAdapter.readBook?.(name) ?? currentAdapter.openBook(name));
        if (!isCurrent()) return;
        const snapshots = uids.map((uid) => entryVersionData(book, uid));
        if (snapshots.some((item) => !item)) return toast('部分条目已不存在，请刷新目录后重新勾选');
        const library = readEntryFavorites();
        const target = library.folders.includes(folder) ? folder : '';
        const starred = new Set(library.items.filter((item) => item.sourceBook === name && item.sourcePresent)
            .map((item) => item.sourceUid));
        const savedAt = Date.now();
        const items = [...library.items];
        snapshots.forEach(({ entry, original }, index) => {
            const uid = uids[index];
            if (starred.has(uid)) return;
            let id = globalThis.crypto?.randomUUID?.() ?? `${savedAt}-${Math.random().toString(36).slice(2)}`;
            while (items.some((item) => item.id === id)) id += '-';
            items.push({ id, folder: target, sourceBook: name, sourceUid: uid, sourcePresent: true, savedAt, entry, original });
        });
        const added = items.length - library.items.length;
        const skipped = uids.length - added;
        if (added && !saveEntryFavorites({ ...library, items })) return toast('收藏未保存，请检查本机存储空间');
        state.reader.batchUids.clear();
        renderTocGroups();
        renderTocList();
        toast(added ? `已收藏 ${added} 项到「${target || DEFAULT_FAVORITE_FOLDER}」${skipped ? `，跳过 ${skipped} 项已收藏条目` : ''}`
            : '所选条目已经收藏，可在收藏文件夹中调整分类');
    }, '无法读取所选条目，收藏未保存');
}

function renderFavoriteEntryOptions(library = readEntryFavorites()) {
    const select = refs.favoriteEntry;
    const previous = select.value;
    const items = library.items.filter((item) => item.folder === refs.favoriteTarget.value);
    const placeholder = new Option(items.length ? '选择要复制的收藏条目' : '此文件夹暂无收藏条目', '');
    placeholder.disabled = true;
    select.replaceChildren(placeholder, ...items.map((item) =>
        new Option(`${entryTitle(item.entry)}（收藏自：${item.sourceBook}）`, item.id)));
    select.value = items.some((item) => item.id === previous) ? previous : '';
}

async function insertSelectedFavorite() {
    if (typeof adapter.insertFavoriteEntries !== 'function') return toast('当前环境不支持复制收藏条目');
    const id = refs.favoriteEntry.value;
    const item = id && readEntryFavorites().items.find((item) => item.id === id && item.folder === refs.favoriteTarget.value);
    if (!item) {
        renderTocGroups();
        return toast('收藏列表已变化，请重新选择');
    }
    await runBulkReaderTask(async ({ name, isCurrent, currentAdapter }) => {
        const { data } = await currentAdapter.insertFavoriteEntries(name, [item]);
        if (!isCurrent()) return;
        state.reader.data = data;
        if (state.selected === name) state.selectedData = data;
        bookTokenMetrics.delete(name);
        rememberBookMetrics(name, data);
        refs.favoriteEntry.value = '';
        renderReader();
        renderShelf();
        renderTop();
        toast(`已复制到「${name}」，收藏原样保留`);
    }, '未能确认复制成功，请先检查当前世界书是否已有新条目');
}

function favoriteEntryDetails({ entry }) {
    const label = (options, value) => options.find(([id]) => id === Number(value))?.[1] ?? '未设置';
    const keywords = (value) => keysText(value) || '无';
    const meta = [
        ['主关键词', keywords(entry.key)], ['次关键词', keywords(entry.keysecondary)],
        ['状态', entry.disable ? '未开启' : '已开启'],
        ['触发方式', entry.constant ? '常驻（蓝灯）' : entry.vectorized ? '向量匹配' : '关键词（绿灯）'],
        ['触发逻辑', entry.selective ? label(LOGIC_OPTIONS, entry.selectiveLogic ?? 0) : '未启用次关键词条件'],
        ['插入位置', label(POSITION_OPTIONS, entry.position ?? 0)], ['插入顺序', entry.order ?? 0],
        ['触发概率', entry.useProbability === false ? '未启用概率限制' : `${entry.probability ?? 100}%`],
        ['扫描深度', entry.scanDepth ?? '跟随全局'], ['注入分组', entry.group || '无'],
    ];
    if (Number(entry.position) === 4) meta.push(['@D 深度', entry.depth ?? 4], ['角色', label(ROLE_OPTIONS, entry.role ?? 0)]);
    return `<dl>${meta.map(([key, value]) => `<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
        <strong>完整正文</strong><pre>${esc(entry.content || '（无正文）')}</pre>
        <details><summary>查看所有原始字段</summary><pre>${esc(JSON.stringify(entry, null, 2))}</pre></details>`;
}

function openFavoriteFolder(folder) {
    const { name, session, loading } = state.reader;
    if (!name || loading || readerChanges.has(name) || otherReaderWrites.has(name)) return;
    const library = readEntryFavorites();
    if (!favoriteFolders(library).includes(folder)) return;
    const folderName = folder || DEFAULT_FAVORITE_FOLDER;
    const { body, close, onDismiss } = openModal(`
        <header class="wbv-favorite-modal-head"><h3>收藏 · ${esc(folderName)}</h3>
            <button type="button" data-favorite-close aria-label="关闭收藏文件夹" autofocus>×</button></header>
        <p>勾选后复制到「${esc(name)}」；收藏和来源条目都会保留。</p>
        <div class="wbv-favorite-list" data-favorite-list role="region" aria-label="收藏条目" tabindex="0"></div>
        <footer class="wbv-favorite-modal-footer">
            <p data-favorite-status aria-live="polite"></p><button type="button" data-favorite-insert disabled>确认放入当前世界书</button>
        </footer>`, 'wbv-modal-favorites');
    const list = body.querySelector('[data-favorite-list]');
    const status = body.querySelector('[data-favorite-status]');
    const insert = body.querySelector('[data-favorite-insert]');
    const closeButton = body.querySelector('[data-favorite-close]');
    const selected = new Set();
    let saving = false;
    let changed = false;
    const sync = (message) => {
        status.textContent = message ?? `已选 ${selected.size} 项`;
        insert.disabled = saving || !selected.size;
        closeButton.disabled = saving;
        list.querySelectorAll('input, select, button').forEach((control) => { control.disabled = saving; });
    };
    const render = () => {
        const latest = readEntryFavorites();
        const items = latest.items.filter((item) => item.folder === folder);
        for (const id of selected) if (!items.some((item) => item.id === id)) selected.delete(id);
        list.innerHTML = items.length ? items.map((item) => {
            const { id, entry } = item;
            return `<article class="wbv-favorite-item">
                <label class="wbv-favorite-item-title"><input type="checkbox" data-favorite-check="${esc(id)}" ${selected.has(id) ? 'checked' : ''}>
                    <strong>${esc(entryTitle(entry))}</strong></label>
                <p>收藏自：<strong>${esc(item.sourceBook)}</strong>${item.savedAt ? ` · ${esc(new Date(item.savedAt).toLocaleString('zh-CN'))}` : ''}</p>
                <details><summary>查看关键词、设置和正文</summary>${favoriteEntryDetails(item)}</details>
                <div class="wbv-favorite-item-tools"><label>移动到 <select data-favorite-move="${esc(id)}" aria-label="移动 ${esc(entryTitle(entry))} 到其他文件夹">
                    <option value="" selected disabled>选择文件夹</option>${favoriteFolders(latest).filter((target) => target !== folder)
                        .map((target) => `<option value="f:${esc(target)}">${esc(target || DEFAULT_FAVORITE_FOLDER)}</option>`).join('')}</select></label>
                    <button type="button" data-favorite-remove="${esc(id)}">取消收藏</button></div>
            </article>`;
        }).join('') : '<p class="wbv-favorite-empty">这个文件夹还没有收藏。关闭弹窗后，勾选当前书的条目并点「收藏所选」。</p>';
        sync();
    };
    const dismiss = () => {
        if (saving) return;
        close();
        if (changed && state.reader.session === session) {
            renderTocGroups();
            renderTocList();
            [...refs.tocGroups.querySelectorAll('[data-act="favorite-open"]')]
                .find((button) => button.dataset.folder === folder)?.focus({ preventScroll: true });
        }
    };
    onDismiss(dismiss);
    closeButton.addEventListener('click', dismiss);
    list.addEventListener('change', (event) => {
        if (saving) return;
        const check = event.target.dataset.favoriteCheck;
        if (check !== undefined) {
            if (event.target.checked) selected.add(check);
            else selected.delete(check);
            sync();
        }
        const move = event.target.dataset.favoriteMove;
        if (move === undefined || !event.target.value.startsWith('f:')) return;
        const target = event.target.value.slice(2);
        const latest = readEntryFavorites();
        if (!favoriteFolders(latest).includes(target)) return render();
        const items = latest.items.map((item) => item.id === move ? { ...item, folder: target } : item);
        if (!saveEntryFavorites({ ...latest, items })) {
            event.target.selectedIndex = 0;
            return sync('移动未保存，请检查本机存储空间');
        }
        changed = true;
        render();
        sync(`已移动到「${target || DEFAULT_FAVORITE_FOLDER}」`);
    });
    list.addEventListener('click', (event) => {
        const button = event.target.closest('[data-favorite-remove]');
        if (!button || saving) return;
        if (!button.hasAttribute('data-confirm-remove')) {
            button.setAttribute('data-confirm-remove', '');
            button.textContent = '确认取消收藏';
            return sync('只移除收藏副本，不会删除世界书条目。');
        }
        const latest = readEntryFavorites();
        const items = latest.items.filter((item) => item.id !== button.dataset.favoriteRemove);
        if (!saveEntryFavorites({ ...latest, items })) return sync('未能取消收藏，请检查本机存储空间');
        changed = true;
        render();
        sync('已取消收藏');
    });
    insert.addEventListener('click', async () => {
        if (saving || !selected.size || state.reader.session !== session || state.reader.batchMode !== 'favorite'
            || state.reader.loading || readerChanges.has(name) || otherReaderWrites.has(name)) return;
        if (typeof adapter.insertFavoriteEntries !== 'function') return sync('当前环境不支持放入收藏');
        const items = readEntryFavorites().items.filter((item) => item.folder === folder && selected.has(item.id));
        if (items.length !== selected.size) {
            render();
            return sync('收藏列表已变化，请重新勾选');
        }
        saving = true;
        sync('正在保存到世界书…');
        try {
            await runBulkReaderTask(async ({ isCurrent, currentAdapter }) => {
                let data;
                try {
                    ({ data } = await currentAdapter.insertFavoriteEntries(name, items));
                } catch (error) {
                    console.warn('[WBV] 收藏条目放入失败', error);
                    if (body.isConnected) sync('未能确认写入成功，请先检查当前书是否已有新条目。');
                    return;
                }
                if (!isCurrent() || !body.isConnected) return;
                state.reader.data = data;
                if (state.selected === name) state.selectedData = data;
                bookTokenMetrics.delete(name);
                rememberBookMetrics(name, data);
                saving = false;
                dismiss();
                renderReader();
                renderShelf();
                renderTop();
                [...refs.tocGroups.querySelectorAll('[data-act="favorite-open"]')]
                    .find((button) => button.dataset.folder === folder)?.focus({ preventScroll: true });
                toast(`已放入 ${items.length} 项到「${name}」，收藏原样保留`);
            }, '未能确认放入收藏，请检查当前书');
        } finally {
            saving = false;
            if (body.isConnected) sync(status.textContent);
        }
    });
    render();
}

async function copyReaderEntries() {
    if (!adapter.copyEntries) return toast('当前环境不支持迁移条目');
    const target = refs.copyTarget.value;
    const uids = [...state.reader.batchUids];
    if (!target || !uids.length) return;
    await runBulkReaderTask(async ({ name, isCurrent, currentAdapter }) => {
        snapshotDirtyEditors();
        if (uids.some((uid) => state.reader.drafts.has(uid))) return toast('所选条目有未保存的修改，请先保存再复制');
        const copied = await currentAdapter.copyEntries(name, target, uids);
        if (!isCurrent()) return;
        const source = entryGroupsOf(name);
        const destination = entryGroupsOf(target);
        const members = { __proto__: null, ...destination.members };
        const groups = new Set(destination.groups);
        let changed = false;
        for (const { sourceUid, uid } of copied) {
            if (!source.members[sourceUid]?.length) continue;
            members[uid] = [...source.members[sourceUid]];
            for (const group of members[uid]) groups.add(group);
            changed = true;
        }
        const groupsSaved = !changed || saveEntryGroups(target, [...groups], members);
        state.reader.batchUids.clear();
        toast(`已复制 ${copied.length} 个条目到「${target}」，原条目保留${groupsSaved ? '' : '（书架分组未能复制）'}`);
    }, '未能确认复制成功，请先检查目标世界书');
}

async function moveReaderEntries() {
    if (!adapter.moveEntries) return toast('当前环境不支持迁移条目');
    const target = refs.copyTarget.value;
    const uids = [...state.reader.batchUids];
    if (!target || !uids.length) return;
    await runBulkReaderTask(async ({ name, isCurrent, currentAdapter }) => {
        snapshotDirtyEditors();
        if (uids.some((uid) => state.reader.drafts.has(uid))) return toast('所选条目有未保存的修改，请先保存再迁移');
        const { moved, sourceData } = await currentAdapter.moveEntries(name, target, uids);
        if (!isCurrent()) return;
        const source = entryGroupsOf(name);
        const destination = entryGroupsOf(target);
        const destMembers = { __proto__: null, ...destination.members };
        const destGroups = new Set(destination.groups);
        const srcMembers = { __proto__: null, ...source.members };
        let changed = false;
        for (const { sourceUid, uid } of moved) {
            if (source.members[sourceUid]?.length) {
                destMembers[uid] = [...source.members[sourceUid]];
                for (const group of destMembers[uid]) destGroups.add(group);
                changed = true;
            }
            if (Object.hasOwn(srcMembers, sourceUid)) {
                delete srcMembers[sourceUid];
                changed = true;
            }
        }
        const groupsSaved = !changed || (saveEntryGroups(target, [...destGroups], destMembers)
            && saveEntryGroups(name, source.groups, srcMembers));
        state.reader.data = sourceData;
        if (state.selected === name) state.selectedData = sourceData;
        const removedUids = new Set(moved.map(({ sourceUid }) => sourceUid));
        state.reader.openUids = state.reader.openUids.filter((id) => !removedUids.has(id));
        for (const sourceUid of removedUids) state.reader.advancedUids.delete(sourceUid);
        state.reader.batchUids.clear();
        renderReader();
        renderShelf();
        toast(`已迁移 ${moved.length} 个条目到「${target}」${groupsSaved ? '' : '（书架分组未能迁移）'}`);
    }, '未能确认迁移成功，请先检查目标世界书');
}

const ENTRY_CHANGES = new Map([
    ['enable', { disable: false }],
    ['disable', { disable: true }],
    ['blue', { constant: true, vectorized: false }],
    ['green', { constant: false, vectorized: false }],
]);

async function applyReaderChange(uids, change, { batch = false } = {}) {
    const name = state.reader.name;
    const patch = ENTRY_CHANGES.get(change);
    if (!patch || !name || !uids.length || state.reader.loading || readerChanges.has(name) || otherReaderWrites.has(name)) return;
    if (typeof adapter.updateEntries !== 'function') return toast('当前环境不支持这项操作');
    const mountedRoot = root;
    const currentAdapter = adapter;
    const sameReader = () => root === mountedRoot && state.reader.open && state.reader.name === name;
    readerChanges.add(name);
    if (batch) syncBatchChecks();
    else updateBatchControls();
    try {
        const { data, updatedUids } = await currentAdapter.updateEntries(name, uids, patch);
        if (root !== mountedRoot) return;
        if (state.selected === name) state.selectedData = data;
        if (sameReader()) {
            // 已明确保存的字段用新值，其他尚未保存的编辑维持原样。
            snapshotDirtyEditors();
            for (const uid of updatedUids) {
                const draft = state.reader.drafts.get(uid);
                if (!draft) continue;
                for (const field of Object.keys(patch)) delete draft[field];
                if (!Object.keys(draft).length) state.reader.drafts.delete(uid);
                refs.tocList.querySelector(`.wbv-entry-editor[data-uid="${attrSel(uid)}"]`)?.classList.remove('is-dirty');
            }
            state.reader.data = data;
            if (batch) state.reader.batchUids.clear();
            renderReaderHead();
        }
        renderShelf();
        renderTop();
        if (batch) toast(updatedUids.length ? `已处理 ${updatedUids.length} 个条目` : '所选条目已不存在');
        else if (!updatedUids.length) toast('条目已不存在');
    } catch (error) {
        console.error('[WBV] 条目更改失败', error);
        if (root === mountedRoot) toast(error instanceof EntryHistoryError ? error.message : '未能确认保存，请刷新目录后重试');
    } finally {
        readerChanges.delete(name);
        if (sameReader()) {
            renderTocList();
            if (!batch) refs.tocList.querySelector(`.wbv-toc-light[data-uid="${attrSel(uids[0])}"]`)?.focus({ preventScroll: true });
        }
    }
}

async function createReaderEntry(button) {
    const name = state.reader.name;
    const mountedRoot = root;
    if (!name || state.reader.loading || creatingEntries.has(name)) return;
    creatingEntries.add(name);
    button.disabled = true;
    try {
        const result = await adapter.newEntry?.(name);
        if (root !== mountedRoot) return;
        if (!result?.data?.entries || result.uid == null || !Object.hasOwn(result.data.entries, result.uid)) {
            throw new Error('没有收到新增条目');
        }
        if (state.selected === name) state.selectedData = result.data;
        if (state.reader.name !== name) {
            renderShelf();
            return;
        }
        const uid = String(result.uid);
        state.reader.data = result.data;
        // 从搜索/分组页新增时，新条目还没有归组，也不一定匹配搜索。
        state.reader.group = null;
        state.reader.query = '';
        if (refs.tocSearch) refs.tocSearch.value = '';
        if (!state.reader.openUids.includes(uid)) state.reader.openUids.push(uid);
        renderReader();
        renderShelf();
        refs.tocList?.querySelector(`.wbv-entry-editor[data-uid="${attrSel(uid)}"]`)
            ?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        toast('已新建条目，写完点「保存」');
    } catch (error) {
        console.error('[WBV] 新建条目失败', error);
        if (root !== mountedRoot) return;
        // 原版可能在持久化确认前发过事件，失败时重新读取，移除只在缓存里的条目。
        if (state.reader.name === name) {
            try {
                const data = await adapter.openBook(name);
                if (data && root === mountedRoot && state.reader.name === name) {
                    state.reader.data = data;
                    if (state.selected === name) state.selectedData = data;
                    renderReader();
                    renderShelf();
                }
            } catch (readError) {
                console.warn('[WBV] 新建失败后无法重新读取世界书', readError);
            }
        }
        if (root === mountedRoot) toast('未能确认新条目已保存，请刷新目录后重试');
    } finally {
        creatingEntries.delete(name);
        button.disabled = false;
    }
}

async function enterReader(name) {
    if (!name) return;
    state.selected = name;
    resetBatchMode();
    const session = ++state.reader.session;
    state.reader.open = true;
    state.reader.name = name;
    state.reader.tokenUids.clear();
    state.reader.query = '';
    state.reader.group = null;
    state.reader.openUids = [];
    state.reader.advancedUids.clear();
    state.reader.drafts.clear();
    if (refs.tocList) refs.tocList.replaceChildren();
    state.reader.loading = true;
    state.reader.data = null;
    if (refs.tocSearch) refs.tocSearch.value = '';
    scope?.classList.add('wbv-reading');
    renderReader();

    try {
        const data = await adapter.openBook(name);
        if (state.reader.session !== session) return;
        state.reader.data = data;
        state.selectedData = data;
    } catch (error) {
        console.error('[WBV] 打开书页失败', error);
    }

    if (state.reader.session !== session || !shelfIsActive()) return;
    state.reader.loading = false;
    renderReader();
    renderTop();
    root.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function exitReader({ silent = false } = {}) {
    state.reader.session++;
    resetBatchMode();
    state.reader.open = false;
    state.reader.name = null;
    state.reader.tokenUids.clear();
    state.reader.data = null;
    state.reader.openUids = [];
    state.reader.advancedUids.clear();
    state.reader.drafts.clear();
    if (refs.tocList) refs.tocList.replaceChildren();
    scope?.classList.remove('wbv-reading');
    renderTop();
    renderShelf();
    if (!silent) toast('回到书架');
}

async function openEntryHistory(uid) {
    const { name, session } = state.reader;
    if (!name || uid === undefined || readerChanges.has(name) || otherReaderWrites.has(name) || !adapter.getEntryVersions) return;
    const currentAdapter = adapter;
    const isCurrent = () => shelfIsActive() && state.reader.open && state.reader.session === session && state.reader.name === name;
    let result;
    try {
        result = await currentAdapter.getEntryVersions(name, uid);
    } catch (error) {
        if (isCurrent()) toast(error instanceof EntryHistoryError ? error.message : '无法读取当前条目版本');
        return;
    }
    if (!isCurrent() || !result || dismissPanelDialog) return;
    const { current, versions } = result;
    const contentOf = (version) => typeof version.entry.content === 'string' ? version.entry.content : '';
    const describe = (label, data) => ({ label, data, length: Array.from(contentOf(data)).length.toLocaleString('zh-CN') });
    const snapshots = [...versions].reverse().map((item, index) => describe(
        `版本 ${versions.length - index} · ${new Date(item.time).toLocaleString('zh-CN')} · ${HISTORY_REASONS[item.reason] || '修改'}前`, item.data));
    const saved = describe('当前已保存版本', current);
    const { body, close, onDismiss } = openModal(`
        <h3>条目历史版本</h3>
        <p>${esc(entryTitle(current.entry))} · 每条最多保留 ${ENTRY_HISTORY_LIMIT} 个本机快照，不随世界书导出。</p>
        ${snapshots.length ? `<p>在「对比版本」中选择要还原的版本。「比较基准」只用来显示差异，不会被还原。</p>
        <div class="wbv-history-selects">
            <label>比较基准<select data-role="history-before"></select></label>
            <label>对比版本（还原目标）<select data-role="history-after"></select></label>
        </div>
        <p data-role="history-target"></p>
        <div class="wbv-history-diff" data-role="history-diff" tabindex="0" aria-label="条目版本差异"></div>
        <details data-role="history-full"><summary>查看对比版本的完整正文</summary>
            <div class="wbv-history-diff" tabindex="0" aria-label="对比版本完整正文"><pre></pre></div>
        </details>
        <p data-role="history-status" role="status" hidden></p>` : '<p>没有可用的历史。每次在书架保存实际改动时，历史会保留修改前的版本。</p>'}
        <div class="wbv-modal-actions">
            <button type="button" data-role="history-close">关闭</button>
            ${snapshots.length ? '<button type="button" class="primary" data-role="history-restore">还原所选对比版本</button>' : ''}
        </div>
    `, 'wbv-modal-history');
    const closeButton = body.querySelector('[data-role="history-close"]');
    closeButton.addEventListener('click', close);
    if (!snapshots.length) return;
    const first = body.querySelector('[data-role="history-before"]');
    const second = body.querySelector('[data-role="history-after"]');
    const diff = body.querySelector('[data-role="history-diff"]');
    const full = body.querySelector('[data-role="history-full"]');
    const fullText = full.querySelector('pre');
    const targetInfo = body.querySelector('[data-role="history-target"]');
    const restore = body.querySelector('[data-role="history-restore"]');
    const status = body.querySelector('[data-role="history-status"]');
    const versionsByKey = new Map([['current', saved], ...snapshots.map((snapshot, index) => [String(index), snapshot])]);
    for (const [key, version] of versionsByKey) {
        const label = `正文 ${version.length} 字符 · ${version.label}`;
        first.add(new Option(label, key));
        second.add(new Option(label, key));
    }
    first.value = 'current';
    const latestDifferent = snapshots.findIndex(({ data }) => !sameEntryValue(current, data));
    second.value = latestDifferent < 0 ? '0' : String(latestDifferent);
    let pendingTarget = null;
    let saving = false;
    let stale = false;
    onDismiss(() => { if (!saving) close(); });
    const setStatus = (message = '') => { status.textContent = message; status.hidden = !message; };
    const readTarget = () => versionsByKey.get(second.value);
    const resetAction = () => {
        pendingTarget = null;
        restore.textContent = '还原所选对比版本';
        restore.disabled = stale || sameEntryValue(current, readTarget().data);
    };
    const showFullText = () => { fullText.textContent = full.open ? contentOf(readTarget().data) || '（无正文）' : ''; };
    full.addEventListener('toggle', showFullText);
    const renderDiff = () => {
        const before = versionsByKey.get(first.value);
        const target = readTarget();
        diff.innerHTML = entryDiffHtml(before.data, target.data);
        diff.scrollTop = 0;
        targetInfo.textContent = `所选对比版本：${target.label} · 正文 ${target.length} 字符`;
        showFullText();
        resetAction();
        setStatus(stale ? '条目已在别处发生变化，请关闭窗口后重新打开历史。'
            : restore.disabled ? '所选版本与当前已保存版本相同，无需还原。' : '');
    };
    first.addEventListener('change', renderDiff);
    second.addEventListener('change', renderDiff);
    renderDiff();
    restore.addEventListener('click', async () => {
        if (!isCurrent() || state.reader.batchMode || readerChanges.has(name) || otherReaderWrites.has(name) || saving || restore.disabled) return;
        snapshotDirtyEditors();
        if (state.reader.drafts.has(uid)) {
            resetAction();
            return setStatus('这条还有未保存的修改。请关闭窗口，先保存后再还原。');
        }
        const target = readTarget();
        if (pendingTarget !== target) {
            pendingTarget = target;
            restore.textContent = '确认还原所选版本';
            setStatus(`确认还原「${target.label}」的完整条目（正文 ${target.length} 字符）？还原前的当前版本也会存入历史。`);
            return;
        }
        saving = true;
        restore.disabled = first.disabled = second.disabled = closeButton.disabled = true;
        setStatus('正在还原并核对保存结果…');
        try {
            await runOtherReaderWrite(async () => {
                const data = await currentAdapter.restoreEntry(name, uid, current, target.data);
                if (!isCurrent()) return;
                if (!data) {
                    stale = true;
                    setStatus('条目已在别处发生变化，请关闭窗口后重新打开历史。');
                    return;
                }
                close();
                bookTokenMetrics.delete(name);
                state.reader.drafts.delete(uid);
                const editor = `.wbv-entry-editor[data-uid="${attrSel(uid)}"]`;
                refs.tocList.querySelector(editor)?.classList.remove('is-dirty');
                state.reader.data = data;
                if (state.selected === name) state.selectedData = data;
                renderTocList();
                // 正文或标题还原后可能不再匹配原搜索，让用户能马上看到还原的内容。
                if (state.reader.query && state.reader.openUids.includes(uid) && !refs.tocList.querySelector(editor)) {
                    state.reader.query = refs.tocSearch.value = '';
                    renderTocList();
                }
                renderReaderHead();
                renderShelf();
                refs.tocList.querySelector(`${editor} [data-act="entry-history"]`)?.focus({ preventScroll: true });
                toast(`已还原所选版本（正文 ${target.length} 字符）；还原前的版本已保存`);
            });
        } catch (error) {
            console.error('[WBV] 还原条目版本失败', error);
            setStatus(error instanceof EntryHistoryError ? error.message : '还原未确认，请刷新目录后重试。');
        } finally {
            saving = false;
            if (body.isConnected) {
                first.disabled = second.disabled = closeButton.disabled = false;
                resetAction();
            }
        }
    });
}

async function refreshReader({ silent = false } = {}) {
    const { name, session } = state.reader;
    if (!name || !shelfIsActive()) return;
    const isCurrent = () => shelfIsActive() && state.reader.session === session;
    state.reader.loading = true;
    bookTokenMetrics.delete(name);
    renderReader();
    try {
        let data = await adapter.refreshBook?.(name);
        if (!data && isCurrent()) data = await adapter.openBook(name);
        if (!isCurrent()) return;
        state.reader.data = data || state.reader.data;
        state.selectedData = state.reader.data;
        if (!silent) toast('目录已刷新');
    } catch (error) {
        console.error('[WBV] 刷新目录失败', error);
        if (isCurrent() && !silent) toast('刷新失败');
    } finally {
        if (isCurrent()) {
            state.reader.loading = false;
            renderReader();
        }
    }
}

/** 保存一张展开的条目卡片：收集字段 -> 写回世界书 -> 用最新数据重绘 */
async function saveEntryFromCard(uid, el) {
    const name = state.reader.name;
    const card = el?.closest('.wbv-entry-editor');
    if (!name || !card || uid === undefined) return;
    const patch = collectEntryPatch(card);
    try {
        const data = await adapter.saveEntry?.(name, uid, patch);
        if (!data) {
            toast('保存失败，条目可能已不存在');
            return;
        }
        state.reader.data = data;
        state.selectedData = data;
        state.reader.drafts.delete(uid);
        const current = refs.tocList?.querySelector(`.wbv-entry-editor[data-uid="${attrSel(uid)}"]`);
        current?.classList.remove('is-dirty');
        renderTocList();
        renderReaderHead();
        renderShelf();
        toast('已保存');
    } catch (error) {
        console.error('[WBV] 保存条目失败', error);
        toast(error instanceof EntryHistoryError ? error.message : '保存失败，请重试');
    }
}

async function deleteEntryFromCard(uid) {
    const name = state.reader.name;
    if (!name || uid === undefined) return;
    const entry = state.reader.data?.entries?.[uid];
    const ok = await confirmDialog({
        title: '删除条目',
        text: `确定删除「${entry ? entryTitle(entry) : `条目 ${uid}`}」吗？这个操作不能撤销。`,
        confirm: '删除',
        danger: true,
    });
    if (!ok) return;
    try {
        const data = await adapter.deleteEntry?.(name, uid);
        if (!data || Object.hasOwn(data.entries || {}, uid)) return toast('删除失败，条目未移除');
        state.reader.data = data;
        state.selectedData = data;
        const { groups, members } = entryGroupsOf(name);
        let groupsSaved = true;
        if (Object.hasOwn(members, uid)) {
            const next = { __proto__: null, ...members };
            delete next[uid];
            groupsSaved = saveEntryGroups(name, groups, next);
        }
        state.reader.openUids = state.reader.openUids.filter((id) => id !== uid);
        state.reader.advancedUids.delete(uid);
        refs.tocList?.querySelector(`.wbv-entry-editor[data-uid="${attrSel(uid)}"]`)?.classList.remove('is-dirty');
        state.reader.drafts.delete(uid);
        renderTocList();
        renderReaderHead();
        renderShelf();
        toast(groupsSaved ? '条目已删除' : '条目已删除，但本地分组未能更新');
    } catch (error) {
        console.error('[WBV] 删除条目失败', error);
        toast('删除失败，请重试');
    }
}

/* ------------------------------------------------------------------ */
/* 原版模式：世界书抽屉交还宿主，只保留原来的「书架」按钮               */
/* ------------------------------------------------------------------ */

let backToShelfBtn = null;

function removeBackToShelfButton() {
    backToShelfBtn?.remove();
    backToShelfBtn = null;
}

function mountBackToShelfButton() {
    if (!scope || backToShelfBtn?.isConnected) return;
    backToShelfBtn = document.createElement('button');
    backToShelfBtn.type = 'button';
    backToShelfBtn.className = 'wbv-back-shelf';
    backToShelfBtn.textContent = '书架';
    backToShelfBtn.title = '回到书架';
    backToShelfBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        exitOriginalMode();
    });
    scope.appendChild(backToShelfBtn);
}

function enterOriginalMode() {
    if (!shelfIsActive()) return;
    // 改名、导入等操作会临时借用宿主的弹窗/按钮；等事务结束再交还界面。
    if (bookManagementBusy || bindingWrites || readerChanges.size || otherReaderWrites.size) {
        toast('请等当前世界书操作完成，再切回原版');
        return;
    }
    if (state.sorting && !toggleSortMode()) return;
    if (state.reader.open) exitReader({ silent: true });
    state.originalSettings = true;
    writeSetting('originalMode', true);
    releaseShelfInterface();
    mountBackToShelfButton();
}

function exitOriginalMode() {
    if (!root || !state.originalSettings) return;
    state.originalSettings = false;
    writeSetting('originalMode', false);
    claimShelfInterface();
    void refreshBooks({ loadSelected: true });
}

async function toggleEntry(uid) {
    const name = state.reader.name;
    if (!name || uid === undefined) return;
    try {
        const data = await adapter.toggleEntry?.(name, uid);
        if (data) {
            state.reader.data = data;
            state.selectedData = data;
        }
        renderTocList();
        renderReaderHead();
        renderShelf();
        renderTop();
    } catch (error) {
        console.error('[WBV] 切换条目失败', error);
        toast(error instanceof EntryHistoryError ? error.message : '切换失败，请重试');
    }
}

/* ------------------------------------------------------------------ */
/* 封面裁切                                                            */
/* ------------------------------------------------------------------ */

function handleCoverFile(file) {
    if (!file.type.startsWith('image/')) {
        toast('请选择图片文件');
        return;
    }
    if (file.size > 16 * 1024 * 1024) {
        toast('图片太大，请选 16MB 以内的图片');
        return;
    }

    const name = state.selected;
    const model = effectiveBookModel(name);
    const mountedRoot = root;
    const reader = new FileReader();
    reader.onload = () => {
        const url = String(reader.result || '');
        if (!url || root !== mountedRoot) return;
        const library = coverLibrary;
        const session = shelfSession;
        const current = () => root === mountedRoot && session === shelfSession && shelfIsActive()
            && state.books.some((book) => book.name === name);
        openCropper(url, model).then(async (result) => {
            if (!result || !current()) return;
            const edited = library?.has(name);
            if (library?.preview(name)) {
                const accepted = await confirmDialog({ title: '替换本书封面',
                    text: '这会用单张图片替换本书的可编辑封面设计。素材库中的图片与字体会保留。', confirm: '替换', danger: true });
                if (!accepted || !current()) return;
            }
            const covers = { __proto__: null, ...state.covers, [name]: result.dataUrl };
            if (!writeJson(KEYS.covers, covers)) { toast('封面未保存，请检查浏览器存储后重试'); return; }
            state.covers = covers;
            if (edited) await library.remove(name);
            if (!current()) return;
            if (!state.spines[name]) {
                state.spines[name] = result.color;
                writeJson(KEYS.spines, state.spines);
            }
            if (!state.colors[name]) state.colors[name] = { i: 0, locked: false };
            state.colors[name].locked = true;
            writeJson(KEYS.colors, state.colors);
            updateCardCoverSettings();
            renderShelf();
            if (state.reader.open) renderReaderHead();
            toast('封面已保存，侧封颜色已锁定');
        }).catch((error) => {
            console.warn('[WBV] 替换封面未完成', error);
            if (current()) toast('封面替换未完成，现有设计仍保留');
        });
    };
    reader.readAsDataURL(file);
}

async function openCropper(dataUrl, model) {
    const { close, body, onDismiss } = openModal(`
        <h3>裁切书籍封面</h3>
        <p>拖动图片调整位置，双指或滑杆缩放。当前书模「${model.name}」的封面比例为 ${model.width}:${model.height}（宽 : 高）。</p>
        <div class="wbv-crop-stage" style="--wbv-book-ratio:${model.width} / ${model.height};--wbv-book-shape:${model.width / model.height}">
            <canvas></canvas>
            <div class="wbv-crop-frame"></div>
            <div class="wbv-crop-empty" data-role="crop-empty">载入图片中...</div>
        </div>
        <div class="wbv-crop-tools">
            <span class="wbv-crop-label">缩放</span>
            <input type="range" min="1" max="4" step="0.01" value="1" data-role="crop-zoom">
            <button class="wbv-btn" type="button" data-role="crop-reset">重置</button>
        </div>
        <p class="wbv-file-note">封面会压缩保存在这台设备的浏览器里</p>
        <div class="wbv-modal-actions">
            <button type="button" data-role="crop-cancel">取消</button>
            <button type="button" class="primary" data-role="crop-ok">使用这张封面</button>
        </div>
    `, 'wbv-modal-crop');

    const stage = body.querySelector('.wbv-crop-stage');
    const canvas = body.querySelector('canvas');
    const empty = body.querySelector('[data-role="crop-empty"]');
    const zoomInput = body.querySelector('[data-role="crop-zoom"]');
    const resetBtn = body.querySelector('[data-role="crop-reset"]');
    const cancelBtn = body.querySelector('[data-role="crop-cancel"]');
    const okBtn = body.querySelector('[data-role="crop-ok"]');

    return new Promise((resolve) => {
        let settled = false;
        const resizeObserver = new ResizeObserver(() => {
            if (!settled) measure();
        });
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resizeObserver.disconnect();
            close();
            resolve(value);
        };

        const image = new Image();
        let ready = false;
        let stageW = 0;
        let stageH = 0;
        let baseScale = 1;
        let zoom = 1;
        let offsetX = 0;
        let offsetY = 0;
        let dpr = 1;

        const ctx = canvas.getContext('2d');
        const pointers = new Map();
        let gesture = null;

        function clampOffsets() {
            const scale = baseScale * zoom;
            const maxX = Math.max(0, (image.width * scale - stageW) / 2);
            const maxY = Math.max(0, (image.height * scale - stageH) / 2);
            offsetX = clamp(offsetX, -maxX, maxX);
            offsetY = clamp(offsetY, -maxY, maxY);
        }

        function draw() {
            if (!ready) return;
            const scale = baseScale * zoom;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.save();
            ctx.translate(stageW / 2 + offsetX, stageH / 2 + offsetY);
            ctx.scale(scale, scale);
            ctx.drawImage(image, -image.width / 2, -image.height / 2);
            ctx.restore();
        }

        function measure() {
            const rect = stage.getBoundingClientRect();
            stageW = rect.width;
            stageH = rect.height;
            dpr = Math.min(2, globalThis.devicePixelRatio || 1);
            canvas.width = Math.round(stageW * dpr);
            canvas.height = Math.round(stageH * dpr);
            baseScale = Math.max(stageW / image.width, stageH / image.height);
            clampOffsets();
            draw();
        }

        function setZoom(nextZoom, anchorX, anchorY) {
            if (!ready) return;
            const previous = baseScale * zoom;
            const next = baseScale * clamp(nextZoom, 1, 4);
            if (anchorX !== undefined && anchorY !== undefined) {
                offsetX = anchorX - (anchorX - offsetX) * (next / previous);
                offsetY = anchorY - (anchorY - offsetY) * (next / previous);
            }
            zoom = clamp(nextZoom, 1, 4);
            zoomInput.value = String(zoom);
            clampOffsets();
            draw();
        }

        image.onload = () => {
            if (settled) return;
            ready = true;
            empty.style.display = 'none';
            measure();
            resizeObserver.observe(stage);
        };
        image.onerror = () => {
            empty.textContent = '图片读取失败';
        };
        image.src = dataUrl;

        const onPointerDown = (event) => {
            if (!ready) return;
            stage.setPointerCapture?.(event.pointerId);
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            if (pointers.size === 1) {
                gesture = {
                    type: 'drag',
                    startX: event.clientX,
                    startY: event.clientY,
                    offsetX,
                    offsetY,
                };
            } else if (pointers.size === 2) {
                const [a, b] = [...pointers.values()];
                gesture = {
                    type: 'pinch',
                    distance: Math.hypot(a.x - b.x, a.y - b.y),
                    zoom,
                };
            }
        };

        const onPointerMove = (event) => {
            if (!pointers.has(event.pointerId) || !gesture) return;
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            if (gesture.type === 'drag' && pointers.size === 1) {
                offsetX = gesture.offsetX + (event.clientX - gesture.startX);
                offsetY = gesture.offsetY + (event.clientY - gesture.startY);
                clampOffsets();
                draw();
            } else if (gesture.type === 'pinch' && pointers.size === 2) {
                const [a, b] = [...pointers.values()];
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                if (gesture.distance > 0) {
                    setZoom(gesture.zoom * (distance / gesture.distance));
                }
            }
        };

        const onPointerUp = (event) => {
            pointers.delete(event.pointerId);
            if (!pointers.size) {
                gesture = null;
            } else if (pointers.size === 1) {
                const [p] = [...pointers.values()];
                gesture = {
                    type: 'drag',
                    startX: p.x,
                    startY: p.y,
                    offsetX,
                    offsetY,
                };
            }
        };

        stage.addEventListener('pointerdown', onPointerDown);
        stage.addEventListener('pointermove', onPointerMove);
        stage.addEventListener('pointerup', onPointerUp);
        stage.addEventListener('pointercancel', onPointerUp);

        stage.addEventListener('wheel', (event) => {
            if (!ready) return;
            event.preventDefault();
            setZoom(zoom - event.deltaY * 0.0015);
        }, { passive: false });

        zoomInput.addEventListener('input', () => {
            setZoom(Number(zoomInput.value));
        });

        resetBtn.addEventListener('click', () => {
            zoom = 1;
            offsetX = 0;
            offsetY = 0;
            zoomInput.value = '1';
            clampOffsets();
            draw();
        });

        cancelBtn.addEventListener('click', () => finish(null));

        okBtn.addEventListener('click', () => {
            if (!ready) return;
            try {
                const outputScale = Math.round(784 / model.height);
                const outW = model.width * outputScale;
                const outH = model.height * outputScale;
                const out = document.createElement('canvas');
                out.width = outW;
                out.height = outH;
                const outCtx = out.getContext('2d');
                const factor = outW / stageW;
                outCtx.fillStyle = '#ffffff';
                outCtx.fillRect(0, 0, outW, outH);
                outCtx.save();
                outCtx.translate(outW / 2 + offsetX * factor, outH / 2 + offsetY * factor);
                const scale = baseScale * zoom * factor;
                outCtx.scale(scale, scale);
                outCtx.drawImage(image, -image.width / 2, -image.height / 2);
                outCtx.restore();

                const sample = document.createElement('canvas');
                sample.width = 24;
                sample.height = 24;
                const sampleCtx = sample.getContext('2d');
                sampleCtx.drawImage(out, 0, 0, 24, 24);
                const pixels = sampleCtx.getImageData(0, 0, 24, 24).data;
                let r = 0;
                let g = 0;
                let b = 0;
                let count = 0;
                for (let i = 0; i < pixels.length; i += 4) {
                    r += pixels[i];
                    g += pixels[i + 1];
                    b += pixels[i + 2];
                    count += 1;
                }
                const color = pastelize([r / count, g / count, b / count]);

                finish({
                    dataUrl: out.toDataURL('image/jpeg', 0.86),
                    color,
                });
            } catch (error) {
                console.error('[WBV] 裁切失败', error);
                toast('裁切失败，请换一张图片试试');
            }
        });

        onDismiss(() => finish(null));
        cancelBtn.focus({ preventScroll: true });
    });
}

/* ------------------------------------------------------------------ */
/* 弹窗与提示                                                          */
/* ------------------------------------------------------------------ */

// 将弹窗、提示条和拖动预览挂到抽屉外，避免被抽屉裁切。
let portal = null;

function ensurePortal() {
    if (portal && portal.isConnected) return portal;
    portal = document.getElementById('wbv-portal');
    if (!portal) {
        portal = document.createElement('div');
        portal.id = 'wbv-portal';
        document.body.appendChild(portal);
    }
    // portal 是懒创建的，初始化那会儿还不存在，这里补一次强调色
    applyAccent();
    return portal;
}

let dismissPanelDialog = null;

function openModal(innerHtml, extraClass = '') {
    dismissPanelDialog?.();
    const trigger = document.activeElement;
    const body = document.createElement('dialog');
    body.className = `wbv-modal ${extraClass}`.trim();
    body.innerHTML = innerHtml;
    const heading = body.querySelector('h3');
    if (heading) {
        heading.id ||= 'wbv-modal-title';
        body.setAttribute('aria-labelledby', heading.id);
    }
    let onCancel;
    const dismiss = () => onCancel ? onCancel() : close();
    const close = () => {
        if (dismissPanelDialog !== dismiss) return;
        dismissPanelDialog = null;
        body.close();
        body.remove();
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
    body.addEventListener('keydown', (event) => {
        // Esc 由原生 dialog 处理，避免酒馆同时响应并关闭抽屉。
        if (event.key === 'Escape') event.stopPropagation();
    });
    body.addEventListener('cancel', (event) => {
        event.preventDefault();
        dismiss();
    });
    body.addEventListener('close', () => {
        if (dismissPanelDialog === dismiss) dismiss();
    });
    ensurePortal().appendChild(body);
    body.showModal();
    dismissPanelDialog = dismiss;
    return { body, close, onDismiss: (callback) => { onCancel = callback; } };
}

function showHeatStats() {
    if (!shelfIsActive() || state.reader.open) return;
    const currentAdapter = adapter;
    const { body, close } = openModal(`
        <header class="wbv-heat-head">
            <h3>使用热度统计</h3>
            <button type="button" data-heat-close aria-label="关闭使用热度统计" autofocus>×</button>
        </header>
        <div class="wbv-heat-scroll" role="region" aria-label="世界书使用排名" tabindex="0">
            <div class="wbv-heat-summary">
                <span data-heat-total></span>
                <button type="button" class="wbv-heat-order-trigger" data-heat-order aria-haspopup="dialog"
                    aria-controls="wbv-heat-order-dialog" aria-expanded="false">
                    <span class="wbv-heat-order-symbol" aria-hidden="true"></span><span data-heat-order-label>使用最多</span>
                    <span class="wbv-heat-order-chevron" aria-hidden="true"></span>
                </button>
            </div>
            <p class="wbv-heat-note" data-heat-note>每给角色发一条消息，已启用的全局书、当前聊天书和该角色绑定的书各记 1 次；同一本书不重复计数。</p>
            <div data-heat-list></div>
        </div>
        <dialog id="wbv-heat-order-dialog" class="wbv-modal wbv-heat-order-dialog" aria-labelledby="wbv-heat-order-title">
            <header class="wbv-heat-head">
                <h3 id="wbv-heat-order-title">榜单排序</h3>
                <button type="button" data-heat-order-close aria-label="关闭榜单排序">×</button>
            </header>
            <div class="wbv-heat-order-options">
                <button type="button" class="wbv-heat-order-option" data-heat-choice="most" aria-pressed="true">
                    <span><strong>使用最多</strong><small>按使用次数从高到低</small></span>
                    <span class="wbv-heat-order-check" aria-hidden="true"></span>
                </button>
                <button type="button" class="wbv-heat-order-option" data-heat-choice="least" aria-pressed="false">
                    <span><strong>使用最少</strong><small>从低到高，包含从未使用的书</small></span>
                    <span class="wbv-heat-order-check" aria-hidden="true"></span>
                </button>
            </div>
        </dialog>
    `, 'wbv-modal-heat');
    const total = body.querySelector('[data-heat-total]');
    const order = body.querySelector('[data-heat-order]');
    const orderLabel = order.querySelector('[data-heat-order-label]');
    const orderDialog = body.querySelector('#wbv-heat-order-dialog');
    const choices = [...orderDialog.querySelectorAll('[data-heat-choice]')];
    const note = body.querySelector('[data-heat-note]');
    const scroll = body.querySelector('.wbv-heat-scroll');
    const list = body.querySelector('[data-heat-list]');
    let sortMode = 'most';
    let ranked = [];
    let books = null;
    const compareNames = (a, b) => a.localeCompare(b, 'zh-CN') || (a < b ? -1 : Number(a > b));
    const counts = new Intl.NumberFormat('zh-CN');
    const usageText = (count) => `${counts.format(count)} 次使用`;

    const usageNote = note.textContent;
    const renderBook = ({ name, count }, index, top) => {
        const rank = index + 1;
        const face = bookFaceHtml(effectiveBookModel(name), bookCoverOptions(name));
        return `<div class="wbv-heat-book ${top ? 'wbv-heat-top' : 'wbv-heat-row'}"
            data-heat-index="${index}" ${top ? `data-rank="${rank}"` : ''}>
            ${top ? '' : `<span class="wbv-heat-rank">${String(rank).padStart(2, '0')}</span>`}
            <span class="wbv-heat-cover">${face}${top ? `<span class="wbv-heat-badge">Top${rank}</span>` : ''}</span>
            <span class="wbv-heat-name" title="${esc(name)}">${esc(name)}</span>
            <span class="wbv-heat-count">${usageText(count)}</span>
        </div>`;
    };
    const render = () => {
        if (books === null) return;
        const stats = heatStatsLocal();
        const least = sortMode === 'least';
        total.innerHTML = `共 <strong>${counts.format(books.length)}</strong> 本世界书`;
        note.textContent = usageNote + (!stopHeatWatch ? ' 当前宿主不支持记录新的聊天使用次数。'
            : stats.unsaved ? ' 本地存储不可用，新增次数暂时只保留在此页面。' : '');
        scroll.scrollTop = 0;
        ranked = books.map((name) => ({ name, count: heatCount(stats.books[name]) }))
            .filter(({ count }) => least || count > 0)
            .sort((a, b) => (least ? a.count - b.count : b.count - a.count) || compareNames(a.name, b.name));
        if (!ranked.length) {
            list.innerHTML = `<p class="wbv-heat-empty" role="status">${books.length
                ? '还没有使用记录。切换到「使用最少」可查看全部世界书。'
                : '书架上还没有世界书。'}</p>`;
            return;
        }
        const podium = ranked.slice(0, 3).map((book, index) => renderBook(book, index, true)).join('');
        const rows = ranked.slice(3).map((book, index) => renderBook(book, index + 3, false)).join('');
        list.innerHTML = `<div class="wbv-heat-podium">${podium}</div>${rows}`;
    };
    const closeOrder = () => {
        if (!orderDialog.open) return;
        orderDialog.close();
        order.setAttribute('aria-expanded', 'false');
        order.focus({ preventScroll: true });
    };
    order.addEventListener('click', () => {
        if (orderDialog.open) return;
        orderDialog.showModal();
        order.setAttribute('aria-expanded', 'true');
        choices.find((choice) => choice.dataset.heatChoice === sortMode)?.focus({ preventScroll: true });
    });
    orderDialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        closeOrder();
    });
    orderDialog.addEventListener('close', () => {
        if (!orderDialog.open) order.setAttribute('aria-expanded', 'false');
    });
    orderDialog.addEventListener('click', (event) => {
        if (event.target !== orderDialog) return;
        const { left, right, top, bottom } = orderDialog.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) closeOrder();
    });
    orderDialog.querySelector('[data-heat-order-close]').addEventListener('click', closeOrder);
    for (const choice of choices) {
        choice.addEventListener('click', () => {
            if (sortMode !== choice.dataset.heatChoice) {
                sortMode = choice.dataset.heatChoice;
                orderLabel.textContent = choice.querySelector('strong').textContent;
                for (const option of choices) option.setAttribute('aria-pressed', String(option === choice));
                render();
            }
            closeOrder();
        });
    }
    body.addEventListener('wbv-theme-changed', () => {
        for (const button of list.querySelectorAll('[data-heat-index]')) {
            const { name } = ranked[Number(button.dataset.heatIndex)];
            const face = button.querySelector('.wbv-book-front');
            face?.insertAdjacentHTML('afterend', bookFaceHtml(effectiveBookModel(name), bookCoverOptions(name)));
            face?.remove();
        }
    });
    body.querySelector('[data-heat-close]').addEventListener('click', close);
    list.innerHTML = '<p class="wbv-heat-empty" role="status">正在读取世界书…</p>';
    Promise.resolve().then(() => currentAdapter.getBooks()).then((data) => {
        if (!body.isConnected) return;
        books = validBookNames(data.map(({ name }) => name));
        render();
    }).catch((error) => {
        if (!body.isConnected) return;
        console.warn('[WBV] 无法读取世界书热度榜', error);
        list.innerHTML = '<p class="wbv-heat-empty" role="status">无法读取世界书列表，请关闭后重试。</p>';
    });
}

function chooseBookModel(bookName = null) {
    const independent = bookName !== null;
    const override = independent ? independentBookModel(bookName) : null;
    const current = override || bookModelOf(state.bookModel);
    const { body, close } = openModal(`
        <h3>${independent ? '独立书模' : '全局书模'}</h3>
        <p>${independent
            ? `仅修改「${esc(bookName)}」。${override ? '当前使用独立书模，可恢复跟随全局。' : '当前跟随全局书模。'}`
            : '应用于未设置独立书模的书籍。'}左右切换预览，已上传的封面会保留。</p>
        <div class="wbv-model-carousel">
            <button type="button" data-role="model-prev" aria-label="上一款书模">‹</button>
            <div class="wbv-model-preview" data-role="model-preview"></div>
            <button type="button" data-role="model-next" aria-label="下一款书模">›</button>
        </div>
        <div class="wbv-model-info" aria-live="polite" aria-atomic="true">
            <strong data-role="model-name"></strong>
            <p data-role="model-ratio"></p>
            <p data-role="model-description"></p>
            <p data-role="model-position"></p>
        </div>
        <p class="wbv-model-error" data-role="model-error" role="alert" hidden></p>
        <div class="wbv-modal-actions wbv-model-actions">
            ${override ? '<button type="button" data-role="model-follow">恢复跟随全局</button>' : ''}
            <button type="button" data-role="model-cancel">取消</button>
            <button type="button" class="primary" data-role="model-save">保存书模</button>
        </div>
    `, 'wbv-modal-model');
    const get = (role) => body.querySelector(`[data-role="model-${role}"]`);
    const preview = get('preview');
    const name = get('name');
    const ratio = get('ratio');
    const description = get('description');
    const position = get('position');
    const error = get('error');
    const sampleBook = bookName ?? state.selected;
    let index = BOOK_MODELS.indexOf(current);

    const paintPreview = () => {
        const sample = sampleBook ? bookCoverOptions(sampleBook) : { color: themePalette()[0].base };
        preview.innerHTML = bookFaceHtml(BOOK_MODELS[index], { ...sample, className: 'wbv-model-sample' });
    };
    body.addEventListener('wbv-theme-changed', paintPreview);

    const render = () => {
        const model = BOOK_MODELS[index];
        paintPreview();
        name.textContent = model.name;
        ratio.textContent = `封面比例（宽 : 高）：${model.width}:${model.height}`;
        description.textContent = model.description;
        position.textContent = `${index + 1} / ${BOOK_MODELS.length}${model.id === current.id ? ' · 当前使用' : ''}`;
        error.hidden = true;
    };
    const step = (direction) => {
        index = (index + direction + BOOK_MODELS.length) % BOOK_MODELS.length;
        render();
    };
    get('prev').addEventListener('click', () => step(-1));
    get('next').addEventListener('click', () => step(1));
    body.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        event.stopPropagation();
        step(event.key === 'ArrowLeft' ? -1 : 1);
    });
    const save = (model) => {
        if (independent && !state.books.some((book) => book.name === bookName)) {
            error.textContent = '这本书已不存在，请关闭后重新选择。';
            error.hidden = false;
            return;
        }
        const saved = independent ? saveBookModelOverride(bookName, model?.id) : writeSetting('bookModel', model.id);
        if (!saved) {
            error.textContent = '书模未保存，请检查浏览器存储后重试。';
            error.hidden = false;
            return;
        }
        if (!independent) state.bookModel = model.id;
        close();
        renderShelf();
        if (state.reader.open) renderReaderHead();
        toast(model ? `已保存${independent ? '独立' : '全局'}书模「${model.name}」` : '本书已恢复跟随全局书模');
    };
    get('cancel').addEventListener('click', close);
    get('save').addEventListener('click', () => save(BOOK_MODELS[index]));
    get('follow')?.addEventListener('click', () => save(null));
    render();
}

async function editBookColor(name, trigger) {
    const initialColor = normalizeHexColor(state.mode === 'grid' ? coverColor(name) : spineColor(name)) || '#ffffff';
    const { onDismiss, body, close } = openModal(`
        <form class="wbv-color-form">
            <h3>书本配色</h3>
            <div data-role="color-picker">
                <p>为「${esc(name)}」选择一种颜色，再选择要变色的部位。</p>
                <label class="wbv-color-option wbv-color-field">
                    <span>颜色</span>
                    <input type="color" data-role="book-color" value="${esc(initialColor)}" aria-label="选择颜色">
                    <input class="wbv-color-code" type="text" data-role="color-hex" value="${esc(initialColor.toUpperCase())}"
                        maxlength="7" inputmode="text" autocomplete="off" spellcheck="false" aria-label="颜色编码">
                </label>
                <p class="wbv-color-error" data-role="color-error" role="alert" hidden>请输入有效的 HEX 编码，例如 #A1B2C3。</p>
                <div class="wbv-color-sliders">
                    <label class="wbv-color-slider">
                        <span class="wbv-color-slider-name">饱和度<output data-role="sat-value">0%</output></span>
                        <input type="range" min="0" max="100" step="1" value="0" data-role="color-sat" aria-label="饱和度">
                    </label>
                    <label class="wbv-color-slider">
                        <span class="wbv-color-slider-name">明度<output data-role="val-value">0%</output></span>
                        <input type="range" min="0" max="100" step="1" value="0" data-role="color-val" aria-label="明度">
                    </label>
                </div>
                <div class="wbv-color-compare">
                    <button type="button" class="wbv-color-sample" data-role="color-before"
                        title="点击恢复换前颜色" aria-label="换前色样，点击恢复换前颜色">
                        <span class="wbv-color-sample-swatch" style="--wbv-swatch:${esc(initialColor)}"></span>
                        <span class="wbv-color-sample-text">换前色样<small>${esc(initialColor.toUpperCase())}</small></span>
                    </button>
                    <div class="wbv-color-sample">
                        <span class="wbv-color-sample-swatch" data-role="color-after-swatch" style="--wbv-swatch:${esc(initialColor)}"></span>
                        <span class="wbv-color-sample-text">换后色样<small data-role="color-after-code">${esc(initialColor.toUpperCase())}</small></span>
                    </div>
                </div>
            </div>
            <div data-role="color-scope" hidden>
                <p>请选择要变色的部位。未勾选的部位保持原色。</p>
                <label class="wbv-color-option"><input type="checkbox" name="spine">书脊（侧面）</label>
                <label class="wbv-color-option"><input type="checkbox" name="cover">正面封面</label>
            </div>
            <div class="wbv-modal-actions">
                <button type="button" data-role="color-cancel">取消</button>
                <button type="submit" class="primary" data-role="color-confirm">确认颜色</button>
            </div>
            <div class="wbv-color-favorites" data-role="color-favorites">
                <div class="wbv-palette-save-row">
                    <button class="wbv-btn" type="button" data-role="save-palette">＋ 保存当前配色</button>
                </div>
                <section class="wbv-saved-palettes" aria-label="已保存的配色">
                    <div class="wbv-saved-palettes-heading">已保存配色 <small>点击卡片使用，点击上方 × 删除</small></div>
                    <div class="wbv-palette-list" data-role="saved-palettes" role="list"></div>
                </section>
            </div>
        </form>
    `);
    const form = body.querySelector('form');
    const picker = form.querySelector('[data-role="color-picker"]');
    const scope = form.querySelector('[data-role="color-scope"]');
    const favorites = form.querySelector('[data-role="color-favorites"]');
    const input = form.querySelector('[data-role="book-color"]');
    const hexInput = form.querySelector('[data-role="color-hex"]');
    const colorError = form.querySelector('[data-role="color-error"]');
    const paletteList = form.querySelector('[data-role="saved-palettes"]');
    const savePaletteButton = form.querySelector('[data-role="save-palette"]');
    const ok = form.querySelector('[data-role="color-confirm"]');
    const cancel = form.querySelector('[data-role="color-cancel"]');
    const satInput = form.querySelector('[data-role="color-sat"]');
    const valInput = form.querySelector('[data-role="color-val"]');
    const satValue = form.querySelector('[data-role="sat-value"]');
    const valValue = form.querySelector('[data-role="val-value"]');
    const beforeButton = form.querySelector('[data-role="color-before"]');
    const afterSwatch = form.querySelector('[data-role="color-after-swatch"]');
    const afterCode = form.querySelector('[data-role="color-after-code"]');
    const { spine, cover } = form.elements;

    // 滑条以 HSV 为准：纯色（s=0 或 v=0）的 HEX 会丢失色相，
    // 单独记住色相，把饱和度/明度拖回来时颜色不会变成别的色相。
    let hsv = hexToHsv(initialColor);

    const paintColorUi = (color) => {
        satInput.value = String(Math.round(hsv[1] * 100));
        valInput.value = String(Math.round(hsv[2] * 100));
        satValue.textContent = `${satInput.value}%`;
        valValue.textContent = `${valInput.value}%`;
        satInput.style.setProperty('--wbv-track-from', hsvToHex(hsv[0], 0, hsv[2]));
        satInput.style.setProperty('--wbv-track-to', hsvToHex(hsv[0], 1, hsv[2]));
        valInput.style.setProperty('--wbv-track-from', hsvToHex(hsv[0], hsv[1], 0));
        valInput.style.setProperty('--wbv-track-to', hsvToHex(hsv[0], hsv[1], 1));
        afterSwatch.style.setProperty('--wbv-swatch', color);
        afterCode.textContent = color.toUpperCase();
    };

    const syncHsvFromColor = (color) => {
        const [h, s, v] = hexToHsv(color);
        hsv = [s === 0 || v === 0 ? hsv[0] : h, s, v];
    };

    const renderSavedPalettes = () => {
        if (!state.palettes.length) {
            paletteList.innerHTML = '<div class="wbv-palette-empty">还没有保存的配色</div>';
            return;
        }
        paletteList.innerHTML = state.palettes.map((color) => `
            <div class="wbv-palette-item" role="listitem">
                <button class="wbv-palette-delete" type="button" data-color="${esc(color)}" aria-label="删除配色 ${esc(color)}" title="删除配色">×</button>
                <button class="wbv-palette-select" type="button" data-color="${esc(color)}" aria-label="使用配色 ${esc(color)}" title="使用 ${esc(color)}">
                    <span class="wbv-palette-swatch" style="--wbv-swatch:${esc(color)}"></span>
                    <span class="wbv-palette-code">${esc(color.toUpperCase())}</span>
                </button>
            </div>
        `).join('');
    };

    const syncFromHex = ({ showError = false, format = false } = {}) => {
        const color = normalizeHexColor(hexInput.value);
        const valid = Boolean(color);
        savePaletteButton.disabled = !valid;
        hexInput.setAttribute('aria-invalid', String(!valid));
        colorError.hidden = !showError || valid;
        if (valid) {
            input.value = color;
            if (format) hexInput.value = color.toUpperCase();
            syncHsvFromColor(color);
            paintColorUi(color);
        }
        return color;
    };

    const setColor = (value) => {
        const color = normalizeHexColor(value);
        if (!color) return;
        input.value = color;
        hexInput.value = color.toUpperCase();
        savePaletteButton.disabled = false;
        hexInput.setAttribute('aria-invalid', 'false');
        colorError.hidden = true;
        syncHsvFromColor(color);
        paintColorUi(color);
    };

    const onSliderInput = () => {
        hsv = [hsv[0], Number(satInput.value) / 100, Number(valInput.value) / 100];
        const color = hsvToHex(hsv[0], hsv[1], hsv[2]);
        input.value = color;
        hexInput.value = color.toUpperCase();
        savePaletteButton.disabled = false;
        hexInput.setAttribute('aria-invalid', 'false');
        colorError.hidden = true;
        paintColorUi(color);
    };
    satInput.addEventListener('input', onSliderInput);
    valInput.addEventListener('input', onSliderInput);
    // 换后不满意时，点换前色样一键回到打开弹窗时的原色。
    beforeButton.addEventListener('click', () => setColor(initialColor));

    const saveCurrentPalette = () => {
        const color = syncFromHex({ showError: true, format: true });
        if (!color) return;
        if (state.palettes.some((item) => item.toLowerCase() === color)) {
            toast('这个配色已经保存');
            return;
        }
        const next = [...state.palettes, color];
        if (!writeJson(KEYS.palettes, next)) {
            toast('配色保存失败，浏览器存储可能已满');
            return;
        }
        state.palettes = next;
        renderSavedPalettes();
        toast('配色已保存');
    };

    renderSavedPalettes();
    syncFromHex({ format: true });
    input.addEventListener('input', () => setColor(input.value));
    hexInput.addEventListener('input', () => syncFromHex());
    hexInput.addEventListener('change', () => syncFromHex({ showError: true, format: true }));
    savePaletteButton.addEventListener('click', saveCurrentPalette);
    paletteList.addEventListener('click', (event) => {
        const deleteButton = event.target.closest('.wbv-palette-delete');
        if (deleteButton) {
            const color = normalizeHexColor(deleteButton.dataset.color);
            const next = state.palettes.filter((item) => item.toLowerCase() !== color);
            if (!writeJson(KEYS.palettes, next)) {
                toast('删除失败，请检查浏览器存储');
                return;
            }
            state.palettes = next;
            renderSavedPalettes();
            return;
        }
        const selectButton = event.target.closest('.wbv-palette-select');
        if (selectButton) setColor(selectButton.dataset.color);
    });

    const result = await new Promise((resolve) => {
        const finish = (value) => {
            close();
            resolve(value);
        };
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const color = syncFromHex({ showError: true, format: true });
            if (!color) {
                hexInput.focus();
                return;
            }
            if (scope.hidden) {
                picker.hidden = true;
                scope.hidden = false;
                favorites.hidden = true;
                ok.textContent = '应用颜色';
                ok.disabled = true;
                spine.focus();
            } else if (spine.checked || cover.checked) {
                finish({ color, spine: spine.checked, cover: cover.checked });
            }
        });
        scope.addEventListener('change', () => {
            ok.disabled = !spine.checked && !cover.checked;
        });
        cancel.addEventListener('click', () => finish(null));
        onDismiss(() => finish(null));
        body.addEventListener('keydown', (event) => {
            if (event.key === 'Tab') {
                const fields = (scope.hidden
                    ? [input, hexInput, satInput, valInput, beforeButton, savePaletteButton, ...paletteList.querySelectorAll('button'), cancel, ok]
                    : [spine, cover, cancel, ok])
                    .filter((field) => !field.disabled && !field.hidden);
                const first = fields[0];
                const last = fields.at(-1);
                if (event.shiftKey ? event.target === first : event.target === last) {
                    event.preventDefault();
                    (event.shiftKey ? last : first).focus();
                }
            }
        });
        hexInput.focus();
        hexInput.select();
    });
    if (result && root && state.books.some((book) => book.name === name)) {
        let saved = true;
        if (result.spine) {
            const spines = { ...state.spines, [name]: result.color };
            if (writeJson(KEYS.spines, spines)) state.spines = spines;
            else saved = false;
        }
        if (result.cover) {
            const colors = { ...state.colors, [name]: { ...state.colors[name], coverColor: result.color } };
            if (writeJson(KEYS.colors, colors)) state.colors = colors;
            else saved = false;
        }
        renderShelf();
        if (state.reader.open) renderReaderHead();
        toast(saved ? '书本配色已保存' : '部分配色未能保存，请检查浏览器存储');
    }
    if (trigger.isConnected) trigger.focus();
    else if (state.selected === name) root?.querySelector('[data-act="book-color"]')?.focus();
}

function groupChoiceHtml(group, active) {
    return `<button type="button" class="wbv-choice-chip" data-group-choice="${esc(group)}" aria-pressed="${active}">${esc(group)}</button>`;
}

function openGroupManager(kind, target) {
    const isBook = kind === 'book';
    const { body, close } = openModal(`
        <h3>管理分组</h3>
        <p>${isBook ? '个人分组' : `${esc(target)} · 条目分组`}。新分组不会自动加入任何内容。</p>
        <section class="wbv-group-pane">
            <h4>添加或删除分组</h4>
            <form class="wbv-group-form">
                <input type="text" aria-label="新分组名称" placeholder="输入新分组名称" autocomplete="off" required>
                <button type="submit" class="wbv-choice-chip">新建分组</button>
            </form>
            <div class="wbv-choice-strip" data-role="group-admin-list" aria-label="可管理的分组"></div>
            <div class="wbv-group-confirm" data-role="group-confirm" hidden>
                <p data-role="group-confirm-text"></p>
                <div class="wbv-modal-actions">
                    <button type="button" data-role="group-cancel-delete">取消</button>
                    <button type="button" class="primary is-danger" data-role="group-confirm-delete">删除分组</button>
                </div>
            </div>
        </section>
        ${isBook ? `<section class="wbv-group-pane">
            <h4>为当前世界书选组</h4>
            <p>${target ? `当前选中：${esc(target)}。点亮即加入，再点一次即移出；可以多选。` : '请先选中一本世界书，再为它选组。'}</p>
            <div class="wbv-choice-strip" data-role="book-group-choices" aria-label="当前世界书的分组"></div>
        </section>` : '<p>给条目选组时，请点击该条目开关右侧的「分组」。</p>'}
        <p class="wbv-group-error" data-role="group-error" role="alert" hidden></p>
        <div class="wbv-modal-actions"><button type="button" class="primary" data-role="group-done">完成</button></div>
    `, 'wbv-group-modal');
    const get = (role) => body.querySelector(`[data-role="${role}"]`);
    const form = body.querySelector('form');
    const input = form.querySelector('input');
    const admin = get('group-admin-list');
    const choices = get('book-group-choices');
    const confirmation = get('group-confirm');
    const confirmDelete = get('group-confirm-delete');
    const error = get('group-error');
    let pending = null;
    const names = () => isBook ? Object.keys(state.groups) : entryGroupsOf(target).groups;
    const showError = (message = '') => {
        error.textContent = message;
        error.hidden = !message;
    };
    const setPending = (group) => {
        pending = group;
        confirmation.hidden = group === null;
        if (group !== null) {
            get('group-confirm-text').textContent = `确定删除「${group}」？只删除分组和归组关系，不删除任何${isBook ? '世界书' : '条目'}。`;
            get('group-cancel-delete').focus();
        }
    };
    const focusAdmin = (group) => {
        ([...admin.querySelectorAll('[data-delete-group]')].find((chip) => chip.dataset.deleteGroup === group) || input).focus();
    };
    const draw = () => {
        const groups = names();
        const adminScroll = admin.scrollLeft;
        const choiceScroll = choices?.scrollLeft ?? 0;
        admin.innerHTML = groups.map((group) => `<span class="wbv-group-admin-chip">
            <span>${esc(group)}</span><button type="button" data-delete-group="${esc(group)}" aria-label="删除分组：${esc(group)}" title="删除分组">×</button>
        </span>`).join('') || '<p>还没有分组。</p>';
        admin.scrollLeft = adminScroll;
        if (choices && target) {
            choices.innerHTML = groups.map((group) => groupChoiceHtml(group, state.groups[group].includes(target))).join('')
                || '<p>请先在上方新建分组。</p>';
            choices.scrollLeft = choiceScroll;
        }
    };
    const writeEntryGroups = (groups, members) => {
        if (!saveEntryGroups(target, groups, members)) return false;
        renderTocGroups();
        renderTocList();
        return true;
    };
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        showError();
        const group = input.value.trim();
        if (!group || names().includes(group)) {
            showError(group ? '已有同名分组。' : '请输入分组名称。');
            input.focus();
            return;
        }
        const saved = isBook ? saveBookGroups({ __proto__: null, ...state.groups, [group]: [] })
            : writeEntryGroups([...names(), group], entryGroupsOf(target).members);
        if (!saved) return showError('未能保存分组，请检查浏览器存储后重试。');
        input.value = '';
        setPending(null);
        draw();
        admin.scrollLeft = admin.scrollWidth;
        if (choices) choices.scrollLeft = choices.scrollWidth;
        input.focus();
    });
    admin.addEventListener('click', (event) => {
        const button = event.target.closest('[data-delete-group]');
        if (button) {
            showError();
            setPending(button.dataset.deleteGroup);
        }
    });
    get('group-cancel-delete').addEventListener('click', () => {
        const group = pending;
        setPending(null);
        focusAdmin(group);
    });
    confirmDelete.addEventListener('click', () => {
        if (pending === null) return;
        showError();
        let saved;
        if (isBook) {
            const next = { __proto__: null, ...state.groups };
            delete next[pending];
            saved = saveBookGroups(next);
        } else {
            const { groups, members } = entryGroupsOf(target);
            const next = Object.create(null);
            for (const [uid, labels] of Object.entries(members)) {
                const remaining = labels.filter((label) => label !== pending);
                if (remaining.length) next[uid] = remaining;
            }
            saved = writeEntryGroups(groups.filter((label) => label !== pending), next);
        }
        if (!saved) return showError('未能删除分组，请检查浏览器存储后重试。');
        setPending(null);
        draw();
        input.focus();
    });
    choices?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-group-choice]');
        if (!button || !target) return;
        showError();
        if (!state.books.some((book) => book.name === target)) return showError('当前世界书已不存在。');
        const group = button.dataset.groupChoice;
        const members = state.groups[group];
        if (!members) return;
        const active = members.includes(target);
        const next = { __proto__: null, ...state.groups, [group]: active ? members.filter((name) => name !== target) : [...members, target] };
        if (!saveBookGroups(next)) return showError('未能保存归组，请检查浏览器存储后重试。');
        button.setAttribute('aria-pressed', String(!active));
    });
    get('group-done').addEventListener('click', close);
    draw();
    input.focus({ preventScroll: true });
}

function openEntryGroupPicker(name, uid) {
    const { groups, members } = entryGroupsOf(name);
    const current = new Set(members[uid] || []);
    const { body, close, onDismiss } = openModal(`
        <h3>选择条目分组</h3>
        <p>点亮即加入，再点一次即移出；可以多选。</p>
        <div class="wbv-choice-strip" aria-label="条目分组">
            ${groups.map((group) => groupChoiceHtml(group, current.has(group))).join('') || '<p>还没有分组，请在目录下方点「管理分组」新建。</p>'}
        </div>
        <p class="wbv-group-error" role="alert" hidden></p>
        <div class="wbv-modal-actions"><button type="button" class="primary" data-role="group-done">完成</button></div>
    `, 'wbv-group-modal');
    const error = body.querySelector('[role="alert"]');
    let changed = false;
    const finish = () => {
        close();
        if (!changed || state.reader.name !== name) return;
        renderTocList();
        const rowButton = refs.tocList?.querySelector(`[data-act="entry-group"][data-uid="${attrSel(uid)}"]`);
        (rowButton || refs.tocGroups?.querySelector('button.active'))?.focus({ preventScroll: true });
    };
    body.addEventListener('click', (event) => {
        const button = event.target.closest('[data-group-choice]');
        if (!button) return;
        const groups = entryGroupsOf(name);
        const group = button.dataset.groupChoice;
        if (!groups.groups.includes(group) || !state.reader.data?.entries?.[uid]) return;
        const next = new Set(groups.members[uid] || []);
        if (next.has(group)) next.delete(group);
        else next.add(group);
        const map = { __proto__: null, ...groups.members };
        if (next.size) map[uid] = [...next];
        else delete map[uid];
        if (!saveEntryGroups(name, groups.groups, map)) {
            error.textContent = '未能保存归组，请检查浏览器存储后重试。';
            error.hidden = false;
            return;
        }
        changed = true;
        error.hidden = true;
        button.setAttribute('aria-pressed', String(next.has(group)));
    });
    body.querySelector('[data-role="group-done"]').addEventListener('click', finish);
    onDismiss(finish);
}

function promptDialog({ title, text, placeholder = '', value = '', inputMode = 'text', confirm = '确定', validate }) {
    const { body, close, onDismiss } = openModal(`
        <form>
            <h3>${esc(title)}</h3>
            <p>${esc(text)}</p>
            <input type="text" inputmode="${esc(inputMode)}" aria-label="${esc(title)}" placeholder="${esc(placeholder)}" value="${esc(value)}">
            <p data-role="prompt-error" role="alert" hidden></p>
            <div class="wbv-modal-actions">
                <button type="button" data-role="prompt-cancel">取消</button>
                <button type="submit" class="primary">${esc(confirm)}</button>
            </div>
        </form>
    `);
    const form = body.querySelector('form');
    const input = form.querySelector('input');
    const ok = form.querySelector('[type="submit"]');
    const errorNode = form.querySelector('[data-role="prompt-error"]');
    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            close();
            resolve(value);
        };
        onDismiss(() => finish(null));
        form.querySelector('[data-role="prompt-cancel"]').addEventListener('click', () => finish(null));
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (ok.disabled) return;
            ok.disabled = true;
            try {
                finish(validate ? await validate(input.value) : input.value);
            } catch (error) {
                if (!settled) {
                    errorNode.textContent = error.message;
                    errorNode.hidden = false;
                    ok.disabled = false;
                    input.focus();
                }
            }
        });
        input.focus({ preventScroll: true });
        input.select();
    });
}

function confirmDialog({ title, text, confirm = '确定', danger = false }) {
    const { body, close, onDismiss } = openModal(`
        <h3>${esc(title)}</h3>
        <p>${esc(text)}</p>
        <div class="wbv-modal-actions">
            <button type="button" data-role="confirm-cancel">取消</button>
            <button type="button" class="primary ${danger ? 'is-danger' : ''}" data-role="confirm-ok">${esc(confirm)}</button>
        </div>
    `);
    const ok = body.querySelector('[data-role="confirm-ok"]');
    const cancel = body.querySelector('[data-role="confirm-cancel"]');
    return new Promise((resolve) => {
        const finish = (result) => {
            close();
            resolve(result);
        };
        onDismiss(() => finish(false));
        ok.addEventListener('click', () => finish(true));
        cancel.addEventListener('click', () => finish(false));
        cancel.focus({ preventScroll: true });
    });
}

let toastTimer = null;
function toast(message) {
    if (!shelfIsActive()) return;
    const host = ensurePortal();
    let node = host.querySelector('.wbv-toast');
    if (!node) {
        node = document.createElement('div');
        node.className = 'wbv-toast';
        host.appendChild(node);
    }
    node.textContent = message;
    requestAnimationFrame(() => node.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 2100);
}

/* ------------------------------------------------------------------ */
/* 条目历史：仅保存在本机 IndexedDB，不写入世界书文件。                  */
/* ------------------------------------------------------------------ */

const ENTRY_HISTORY_LIMIT = 30;
const HISTORY_REASONS = { edit: '保存条目', toggle: '切换启用', batch: '修改状态或策略', replace: '批量替换', restore: '还原版本', merge: '合并导入' };

class EntryHistoryError extends Error {}

function withEntryHistory(account, mode, operation) {
    return new Promise((resolve, reject) => {
        const failure = (error) => {
            console.warn('[WBV] 条目历史存储不可用', error);
            reject(new EntryHistoryError('无法访问本机条目历史，请检查浏览器存储后重试'));
        };
        let open;
        try {
            open = globalThis.indexedDB.open(`wbv-entry-history:${account || 'default-user'}`, 1);
        } catch (error) {
            failure(error);
            return;
        }
        open.onupgradeneeded = () => {
            const store = open.result.createObjectStore('entries', { keyPath: ['book', 'uid'] });
            store.createIndex('book', 'book');
        };
        open.onerror = () => failure(open.error);
        open.onblocked = () => failure('数据库升级被另一标签页占用');
        open.onsuccess = () => {
            const db = open.result;
            let result;
            try {
                const transaction = db.transaction('entries', mode);
                transaction.oncomplete = () => { db.close(); resolve(result); };
                transaction.onabort = () => { db.close(); failure(transaction.error); };
                operation(transaction.objectStore('entries'), (value) => { result = value; });
            } catch (error) {
                db.close();
                failure(error);
            }
        };
    });
}

function comparableEntry(value) {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(comparableEntry);
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, comparableEntry(value[key])]));
}

function sameEntryValue(before, after) {
    return before === after || JSON.stringify(comparableEntry(before)) === JSON.stringify(comparableEntry(after));
}

function originalEntryPosition(data, uid) {
    const originals = data.originalData?.entries;
    const index = Array.isArray(originals) ? originals.findIndex((item) => item && String(item.uid ?? item.id) === String(uid)) : -1;
    return { originals, index };
}

function syncOriginalEntryPatch(data, uid, changes) {
    const { originals, index } = originalEntryPosition(data, uid);
    if (index < 0) return;
    const original = originals[index];
    const core = { key: 'keys', keysecondary: 'secondary_keys', order: 'insertion_order', disable: 'enabled',
        content: 'content', comment: 'comment', constant: 'constant', selective: 'selective', selectiveLogic: 'selectiveLogic' };
    for (const [field, value] of changes) {
        if (Object.hasOwn(core, field)) original[core[field]] = field === 'disable' ? !value : structuredClone(value);
        else {
            if (field === 'position') original.position = value === 0 ? 'before_char' : 'after_char';
            original.extensions ??= {};
            const key = field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
            original.extensions[key] = structuredClone(value);
        }
    }
}

function entryVersionData(data, uid) {
    const entry = data?.entries && Object.hasOwn(data.entries, uid) ? data.entries[uid] : null;
    if (!entry) return null;
    const { originals, index } = originalEntryPosition(data, uid);
    return { entry, original: index === -1 ? null : originals[index] };
}

function linkedEntryVersions(record, current) {
    // 原版未被监控；若 UID 被重用或被原版改成不认识的内容，不把旧历史接到当前条目上。
    return record?.anchors?.some((anchor) => sameEntryValue(anchor, current)) ? record.versions : [];
}

function recordEntryVersions(account, book, before, after, uids, reason) {
    const changes = [...new Set(uids.map(String))].flatMap((uid) => {
        const previous = entryVersionData(before, uid);
        const next = entryVersionData(after, uid);
        return previous && next && !sameEntryValue(previous, next) ? [{ uid, previous, next }] : [];
    });
    if (!changes.length) return Promise.resolve();
    const time = Date.now();
    return withEntryHistory(account, 'readwrite', (store) => {
        for (const { uid, previous, next } of changes) {
            const request = store.get([book, uid]);
            request.onsuccess = () => {
                const versions = linkedEntryVersions(request.result, previous);
                const latest = versions.at(-1);
                // 若宿主保存失败后重试，不重复记录相同的上一个完整版本。
                const history = latest && sameEntryValue(latest.data, previous)
                    ? versions : [...versions, { time, reason, data: previous }].slice(-ENTRY_HISTORY_LIMIT);
                store.put({ book, uid, versions: history, anchors: [next, previous] });
            };
        }
    });
}

function readEntryVersions(account, book, uid, current) {
    return withEntryHistory(account, 'readonly', (store, result) => {
        const request = store.get([book, String(uid)]);
        request.onsuccess = () => result(linkedEntryVersions(request.result, current));
    });
}

function forgetEntryVersions(account, book, uids) {
    return withEntryHistory(account, 'readwrite', (store) => {
        for (const uid of uids) store.delete([book, String(uid)]);
    });
}

function updateEntryHistoryBook(account, book, newName = null) {
    return withEntryHistory(account, 'readwrite', (store) => {
        const request = store.index('book').getAll(book);
        request.onsuccess = () => {
            for (const record of request.result) {
                if (newName !== null) store.put({ ...record, book: newName });
                store.delete([book, record.uid]);
            }
        };
    });
}

function entryLineDiff(before, after) {
    const left = before.split(/\r\n|\n|\r/);
    const right = after.split(/\r\n|\n|\r/);
    // 对很长的正文仅比较首尾之间的改动块，避免 LCS 的二次开销。
    let start = 0;
    let end = 0;
    while (start < Math.min(left.length, right.length) && left[start] === right[start]) start++;
    while (end < Math.min(left.length, right.length) - start && left.at(-1 - end) === right.at(-1 - end)) end++;
    const a = left.slice(start, left.length - end);
    const b = right.slice(start, right.length - end);
    let lines = [];
    if ((a.length + 1) * (b.length + 1) > 120_000) {
        lines = [...a.map((line) => ['-', line]), ...b.map((line) => ['+', line])];
    } else {
        const width = b.length + 1;
        const lengths = new Uint32Array((a.length + 1) * width);
        for (let i = a.length - 1; i >= 0; i--) {
            for (let j = b.length - 1; j >= 0; j--) {
                lengths[i * width + j] = a[i] === b[j] ? 1 + lengths[(i + 1) * width + j + 1]
                    : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
            }
        }
        let i = 0;
        let j = 0;
        while (i < a.length || j < b.length) {
            if (i < a.length && j < b.length && a[i] === b[j]) { lines.push([' ', a[i++]]); j++; }
            else if (j === b.length || (i < a.length && lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])) lines.push(['-', a[i++]]);
            else lines.push(['+', b[j++]]);
        }
    }
    const first = start ? [['…', `前 ${start} 行未变`]] : [];
    const last = end ? [['…', `后 ${end} 行未变`]] : [];
    if (!lines.length && before !== after) lines.push(['…', '换行格式发生变化']);
    return [...first, ...lines, ...last];
}

function highlightImportLine(left, right) {
    const a = Array.from(left);
    const b = Array.from(right);
    let start = 0;
    let end = 0;
    const limit = Math.min(a.length, b.length);
    while (start < limit && a[start] === b[start]) start++;
    while (end < limit - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    const to = a.length - end;
    const changed = a.slice(start, to).join('');
    return `${esc(a.slice(0, start).join(''))}${changed ? `<mark>${esc(changed)}</mark>` : ''}${esc(a.slice(to).join(''))}`;
}

function entryDiffHtml(before, after, { full = false } = {}) {
    const fields = Object.keys({ ...before.entry, ...after.entry });
    const summaries = [];
    const labels = new Map([['content', '正文'], ['comment', '标题'], ['key', '主关键词'], ['keysecondary', '次关键词'],
        ['disable', '停用状态'], ['constant', '常驻'], ['vectorized', '向量匹配'], ['order', '插入顺序']]);
    const render = (label, left, right, rawText = false) => {
        if (sameEntryValue(left, right)) return;
        const asText = (value) => rawText && typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? '（无此字段）';
        const lines = entryLineDiff(asText(left), asText(right));
        const shown = !full && lines.length > 600 ? [...lines.slice(0, 300), ['…', '仅预览首尾差异；还原会使用完整快照'], ...lines.slice(-300)] : lines;
        const lineMarkup = ([kind, line], index) => {
            const adjacent = kind === '-' ? shown[index + 1] : kind === '+' ? shown[index - 1] : null;
            const singlePair = adjacent && (kind === '-' && adjacent[0] === '+' && shown[index - 1]?.[0] !== '-' && shown[index + 2]?.[0] !== '+'
                || kind === '+' && adjacent[0] === '-' && shown[index - 2]?.[0] !== '-' && shown[index + 1]?.[0] !== '+');
            const markup = full && rawText && singlePair ? highlightImportLine(line, adjacent[1])
                : esc(!full && line.length > 8000 ? `${line.slice(0, 8000)}…（预览已截断）` : line);
            return `<span class="wbv-diff-${kind === '+' ? 'add' : kind === '-' ? 'remove' : 'context'}">${kind} ${markup}</span>`;
        };
        summaries.push(`<section><h4>${esc(label)}</h4><pre>${shown.map(lineMarkup).join('')}</pre></section>`);
    };
    for (const key of fields) render(labels.get(key) ?? key, before.entry[key], after.entry[key], key === 'content');
    if (full) render('原始条目数据', before.original, after.original);
    else if (!sameEntryValue(before.original, after.original)) summaries.push('<p>导入格式中的原始条目数据也不同；还原时会一并恢复。</p>');
    return summaries.join('') || '<p>这两个版本没有差异。</p>';
}

/* ------------------------------------------------------------------ */
/* 导入预览与同名世界书合并                                            */
/* ------------------------------------------------------------------ */

class ImportReviewError extends Error {}

async function decodeImportBook(file, worldInfo, extractDataFromPng) {
    const raw = /\.png$/i.test(file.name)
        ? extractDataFromPng?.(new Uint8Array(await file.arrayBuffer()), 'naidata')
        : JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    if (!raw || typeof raw !== 'object') throw new Error('文件不包含世界书数据');
    let data = raw;
    const novel = raw.lorebookVersion !== undefined;
    const agnai = raw.kind === 'memory';
    const risu = raw.type === 'risu';
    if (novel || agnai || risu) {
        const list = risu ? raw.data : raw.entries;
        if (!Array.isArray(list)) throw new Error('条目列表格式不正确');
        const keywords = (value) => Array.isArray(value) ? value : typeof value === 'string' ? value.split(',').map((key) => key.trim()) : [];
        const defaults = worldInfo.newWorldInfoEntryTemplate ?? {};
        data = { entries: Object.fromEntries(list.map((entry, uid) => {
            if (!entry || typeof entry !== 'object') throw new Error('条目格式不正确');
            const comment = (risu ? entry.comment : agnai ? entry.name : entry.displayName) ?? '';
            const content = (risu ? entry.content : agnai ? entry.entry : entry.text) ?? '';
            return [uid, { ...defaults, uid, displayIndex: uid, comment, content,
                key: keywords(risu ? entry.key : agnai ? entry.keywords : entry.keys),
                keysecondary: risu ? keywords(entry.secondkey) : [],
                constant: risu ? Boolean(entry.alwaysActive) : false,
                selective: risu ? Boolean(entry.selective) : false,
                vectorized: false, selectiveLogic: 0, position: 0,
                order: (risu ? entry.insertorder : agnai ? entry.weight : entry.contextConfig?.budgetPriority) ?? 0,
                disable: risu ? false : !entry.enabled, addMemo: risu || Boolean(comment.trim()),
                probability: risu ? entry.activationPercent ?? 100 : 100,
                useProbability: risu ? entry.activationPercent ?? true : true,
            }];
        })) };
    }
    if (!data.entries || typeof data.entries !== 'object' || Array.isArray(data.entries)
        || Object.values(data.entries).some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry)
            || (entry.content != null && typeof entry.content !== 'string')
            || (entry.comment != null && typeof entry.comment !== 'string'))) {
        throw new Error('无法识别世界书条目');
    }
    return data;
}

function importedEntryFields(entry) {
    const { uid, displayIndex, ...fields } = entry;
    return fields;
}

function mergeMatchText(value) {
    return String(value ?? '').normalize('NFKC').trim().toLowerCase();
}

function importItems(data) {
    const originalEntries = data.originalData?.entries;
    const originals = new Map(Array.isArray(originalEntries)
        ? originalEntries.filter((item) => item && (item.uid ?? item.id) != null).map((item) => [String(item.uid ?? item.id), item]) : []);
    return Object.entries(data.entries).map(([id, entry]) => ({ id, entry, original: originals.get(id) ?? null }));
}

function originalImportFields(original) {
    if (!original) return null;
    const { uid, id, ...fields } = original;
    return fields;
}

function planImportMerge(current, incoming) {
    const oldItems = importItems(current);
    const newItems = importItems(incoming);
    const matches = new Map();
    const used = new Set();
    const title = ({ entry }) => mergeMatchText(entry.comment);
    const keywords = ({ entry }) => Array.isArray(entry.key) ? JSON.stringify([...new Set(entry.key.map(mergeMatchText).filter(Boolean))].sort()) : '[]';
    const identity = (item) => (title(item) || keywords(item) !== '[]') ? JSON.stringify([title(item), keywords(item)]) : '';
    const semantic = ({ entry }) => JSON.stringify(comparableEntry(importedEntryFields(entry)));
    const body = ({ entry }) => typeof entry.content === 'string' && entry.content.trim() ? entry.content : '';
    // 按确定性从高到低配对；同一个 UID 可能被不同的世界书重复使用，不能单独凭 UID 覆盖。
    const stages = [semantic, identity, title, (item) => keywords(item) === '[]' ? '' : keywords(item), body];
    for (const keyOf of stages) {
        const group = (items, excluded) => {
            const result = new Map();
            for (const item of items) {
                if (excluded.has(item.id)) continue;
                const key = keyOf(item);
                if (key) result.set(key, result.has(key) ? null : item);
            }
            return result;
        };
        const oldGroups = group(oldItems, used);
        for (const [key, item] of group(newItems, matches)) {
            const previous = oldGroups.get(key);
            if (!item || !previous) continue;
            matches.set(item.id, previous);
            used.add(previous.id);
        }
    }
    // 重复标题/关键词时，只有 UID 和可核验的标识同时一致才配对。
    const oldById = new Map(oldItems.map((item) => [item.id, item]));
    const evidence = (item) => [identity(item), body(item), semantic(item)];
    for (const item of newItems) {
        const previous = oldById.get(item.id);
        if (!previous || matches.has(item.id) || used.has(previous.id)) continue;
        if (!evidence(item).some((value, index) => value && value === evidence(previous)[index])) continue;
        matches.set(item.id, previous);
        used.add(previous.id);
    }
    const changes = [];
    let unchanged = 0;
    for (const after of newItems) {
        const before = matches.get(after.id) ?? null;
        if (!before || !sameEntryValue(importedEntryFields(before.entry), importedEntryFields(after.entry))
            || (after.original && !sameEntryValue(originalImportFields(before.original), originalImportFields(after.original)))) {
            changes.push({ before, after });
        } else unchanged++;
    }
    return { changes, unchanged, oldOnly: oldItems.filter((item) => !used.has(item.id)) };
}

function applyImportMerge(name, current, selected, worldInfo) {
    const data = structuredClone(current);
    const added = [];
    const modified = [];
    let nextDisplay = Object.values(current.entries).reduce((max, entry) =>
        Number.isSafeInteger(entry.displayIndex) ? Math.max(max, entry.displayIndex) : max, -1) + 1;
    for (const { before, after } of selected) {
        let id = before?.id;
        let uid = before?.entry.uid;
        if (!before) {
            uid = worldInfo.createWorldInfoEntry(name, data)?.uid;
            if (uid == null || Object.hasOwn(current.entries, uid) || !Object.hasOwn(data.entries, uid)) throw new Error('无法分配条目 UID');
            id = String(uid);
            added.push(id);
        } else modified.push(id);
        const entry = { ...structuredClone(importedEntryFields(after.entry)), uid: uid ?? Number(id) };
        if (!before) entry.displayIndex = nextDisplay++;
        else if (Object.hasOwn(before.entry, 'displayIndex')) entry.displayIndex = before.entry.displayIndex;
        data.entries[id] = entry;
        const { originals, index } = originalEntryPosition(data, id);
        if (after.original) {
            const original = structuredClone(after.original);
            if (Object.hasOwn(original, 'id')) original.id = entry.uid;
            original.uid = entry.uid;
            if (index >= 0) originals[index] = original;
            else {
                data.originalData ??= {};
                if (!Array.isArray(data.originalData.entries)) data.originalData.entries = [];
                data.originalData.entries.push(original);
            }
        } else if (index >= 0) {
            const fields = Object.keys({ ...importedEntryFields(before.entry), ...importedEntryFields(after.entry) });
            syncOriginalEntryPatch(data, id, fields.filter((key) => !sameEntryValue(before.entry[key], entry[key]))
                .map((key) => [key, entry[key]]));
        }
    }
    return { data, added, modified };
}

function importEntryDetails({ entry }) {
    const keywords = (value) => Array.isArray(value) && value.length ? value.join('、') : '无';
    return `<p>主关键词：${esc(keywords(entry.key))} · 次关键词：${esc(keywords(entry.keysecondary))}</p>
        <p>${entry.disable ? '已停用' : '已启用'}${entry.constant ? ' · 常驻' : entry.vectorized ? ' · 向量匹配' : ''}</p>
        <pre>${esc(entry.content || '（无正文）')}</pre>`;
}

function importEntryRow(item, index) {
    return `<details class="wbv-import-row" data-entry="${index}"><summary>${esc(entryTitle(item.entry))} · #${esc(item.id)}</summary></details>`;
}

function wireImportDetails(list, items, render) {
    list.addEventListener('toggle', (event) => {
        const details = event.target;
        if (!details.open || !Object.hasOwn(details.dataset, 'entry') || details.dataset.loaded) return;
        details.dataset.loaded = 'true';
        details.insertAdjacentHTML('beforeend', render(items[Number(details.dataset.entry)]));
    }, true);
}

function importPreviewDialog(file, data) {
    const items = importItems(data);
    const { body, close, onDismiss } = openModal(`
        <h3>导入预览</h3><p>「${esc(file.name)}」· ${items.length} 个条目。展开条目查看详情，此时尚未写入。</p>
        <div class="wbv-import-scroll" tabindex="0" aria-label="导入条目">${items.map(importEntryRow).join('') || '<p>该文件没有条目。</p>'}</div>
        <div class="wbv-modal-actions"><button type="button" data-result="cancel">取消导入</button>
            <button type="button" class="primary" data-result="continue">继续导入</button></div>
    `, 'wbv-import-modal');
    wireImportDetails(body.querySelector('.wbv-import-scroll'), items, importEntryDetails);
    return new Promise((resolve) => {
        const finish = (value) => { close(); resolve(value); };
        onDismiss(() => finish(false));
        body.querySelector('[data-result="cancel"]').onclick = () => finish(false);
        body.querySelector('[data-result="continue"]').onclick = () => finish(true);
    });
}

function chooseImportPreview(file) {
    const { body, close, onDismiss } = openModal(`
        <h3>是否先预览世界书？</h3><p>已选择「${esc(file.name)}」。跳过预览不会跳过已开启的同名对比。</p>
        <div class="wbv-modal-actions"><button type="button" data-choice="cancel">取消导入</button>
            <button type="button" data-choice="skip">跳过预览</button>
            <button type="button" class="primary" data-choice="preview">预览条目</button></div>
    `);
    return new Promise((resolve) => {
        const finish = (choice) => { close(); resolve(choice); };
        onDismiss(() => finish('cancel'));
        for (const button of body.querySelectorAll('[data-choice]')) button.onclick = () => finish(button.dataset.choice);
    });
}

async function importTokenDelta({ before, after }) {
    const text = (item) => item?.entry.disable ? '' : item?.entry.content || '';
    const left = text(before);
    const right = text(after);
    if (left === right) return 0;
    const [oldCount, newCount] = await Promise.all([left ? savedTokenCount(left) : 0, right ? savedTokenCount(right) : 0]);
    return oldCount === null || newCount === null ? null : newCount - oldCount;
}

function mergeReviewDialog(name, { changes, unchanged, oldOnly }) {
    const added = changes.filter(({ before }) => !before).length;
    const { body, close, onDismiss } = openModal(`
        <h3>同名世界书：${esc(name)}</h3>
        <p>新增 ${added} 条 · 修改 ${changes.length - added} 条 · 未变 ${unchanged} 条 · 仅旧书有 ${oldOnly.length} 条（保留）。</p>
        <p>只有能唯一匹配的条目才作为修改，无法可靠匹配的条目按新增处理。勾选要合并的条目，展开查看具体差异。合并不会删除旧条目。</p>
        <p data-role="import-total">整本合并预计 Token 净变化：${changes.length ? '计算中…' : '0'}</p>
        ${changes.length ? '<p data-role="import-breakdown">新增条目与修改条目的 Token 变化：计算中…</p>' : ''}
        <p data-role="import-selected">已选 0 条 · 预计 Token 净变化：0</p>
        <p>仅估算启用条目的正文，不是实际聊天注入量。</p>
        ${changes.length ? `<div class="wbv-import-controls"><button type="button" data-select="add">勾选新增</button>
            <button type="button" data-select="edit">勾选修改</button><button type="button" data-select="clear">取消勾选</button></div>
            <div class="wbv-import-scroll" tabindex="0" aria-label="待合并条目">${changes.map(({ before, after }, index) => `
                <div class="wbv-import-row"><label><input type="checkbox" data-index="${index}">
                    ${before ? '修改' : '新增'} · ${esc(entryTitle(after.entry))}${before && entryTitle(before.entry) !== entryTitle(after.entry) ? `（原「${esc(entryTitle(before.entry))}」）` : ''}
                    <small data-token="${index}"> · 计算中…</small></label>
                    <details data-entry="${index}"><summary>${before ? `查看差异（旧条目 #${esc(before.id)}）` : '查看新增条目'}</summary></details></div>`).join('')}</div>` : '<p>无可合并的条目。</p>'}
        ${oldOnly.length ? `<details class="wbv-import-row"><summary>查看仅旧书有的条目（不会删除）</summary>
            <div class="wbv-import-scroll">${oldOnly.map(({ id, entry }) => `<div>${esc(entryTitle(entry))} · #${esc(id)}</div>`).join('')}</div></details>` : ''}
        <div class="wbv-modal-actions"><button type="button" data-merge="cancel">${changes.length ? '取消' : '关闭'}</button>
            ${changes.length ? '<button type="button" data-merge="all">合并整本</button><button type="button" class="primary" data-merge="selected" disabled>合并所选</button>' : ''}</div>
    `, 'wbv-import-modal');
    const list = body.querySelector('[aria-label="待合并条目"]');
    const boxes = [...body.querySelectorAll('input[data-index]')];
    const tokenLabels = [...body.querySelectorAll('[data-token]')];
    const selectedStatus = body.querySelector('[data-role="import-selected"]');
    const totalStatus = body.querySelector('[data-role="import-total"]');
    const breakdown = body.querySelector('[data-role="import-breakdown"]');
    const selectedButton = body.querySelector('[data-merge="selected"]');
    const deltas = Array.from({ length: changes.length });
    const indices = () => boxes.filter((box) => box.checked).map((box) => Number(box.dataset.index));
    const signed = (value) => `${value > 0 ? '+' : ''}${value.toLocaleString('zh-CN')}`;
    const sum = (values) => values.includes(undefined) ? '计算中…'
        : values.includes(null) ? '不可用' : signed(values.reduce((total, value) => total + value, 0));
    const refreshSelection = () => {
        const chosen = indices();
        if (selectedButton) selectedButton.disabled = !chosen.length;
        selectedStatus.textContent = `已选 ${chosen.length} 条 · 预计 Token 净变化：${sum(chosen.map((index) => deltas[index]))}`;
    };
    if (list) {
        wireImportDetails(list, changes, ({ before, after }) => before
            ? `<div class="wbv-history-diff">${entryDiffHtml(
                { entry: importedEntryFields(before.entry), original: originalImportFields(before.original) },
                { entry: importedEntryFields(after.entry), original: originalImportFields(after.original ?? before.original) },
                { full: true },
            )}</div>`
            : importEntryDetails(after));
        list.addEventListener('change', refreshSelection);
    }
    for (const button of body.querySelectorAll('[data-select]')) button.onclick = () => {
        for (const [index, box] of boxes.entries()) box.checked = button.dataset.select !== 'clear'
            && Boolean(changes[index].before) === (button.dataset.select === 'edit');
        refreshSelection();
    };
    let cursor = 0;
    let refreshPending = false;
    const worker = async () => {
        while (body.open && cursor < changes.length) {
            const index = cursor++;
            const delta = await importTokenDelta(changes[index]).catch(() => null);
            if (!body.open) return;
            deltas[index] = delta;
            tokenLabels[index].textContent = delta === null ? ' · Token 不可用' : ` · ${signed(delta)} Token`;
            if (boxes[index].checked && !refreshPending) {
                refreshPending = true;
                requestAnimationFrame(() => {
                    refreshPending = false;
                    if (body.open) refreshSelection();
                });
            }
        }
    };
    void Promise.all(Array.from({ length: Math.min(4, changes.length) }, worker)).then(() => {
        if (body.open) {
            totalStatus.textContent = `整本合并预计 Token 净变化：${sum(deltas)}`;
            if (breakdown) {
                const addedTokens = deltas.filter((_, index) => !changes[index].before);
                const modifiedTokens = deltas.filter((_, index) => changes[index].before);
                breakdown.textContent = `新增条目：${sum(addedTokens)} Token · 修改条目：${sum(modifiedTokens)} Token`;
            }
            refreshSelection();
        }
    });
    // 逐条结果可先显示；被选数变化时，按已经计算的结果重新统计。
    return new Promise((resolve) => {
        const finish = (value) => { close(); resolve(value); };
        onDismiss(() => finish(null));
        body.querySelector('[data-merge="cancel"]').onclick = () => finish(null);
        if (selectedButton) selectedButton.onclick = () => finish(indices().map((index) => changes[index]));
        const all = body.querySelector('[data-merge="all"]');
        if (all) all.onclick = () => finish(changes);
    });
}

/* ------------------------------------------------------------------ */
/* 两端共用的原版世界书接口                                            */
/* ------------------------------------------------------------------ */

function createTavernAdapter({ script, worldInfo, Popup, POPUP_RESULT, translate, getSanitizedFilename, equalsIgnoreCaseAndAccents, getCharaFilename, getThumbnailUrl, getTokenCountAsync, getTokenizerModel, getAccountHandle, loadCharacterChatBooks, loadGroupChatBooks, extractDataFromPng }) {
    let observer = null;
    let drawerObserver = null;
    let onStoredEdit = null;
    const noteOwnEdit = (name) => onStoredEdit?.(name);
    const cleanup = [];

    const worldNames = () => {
        if (Array.isArray(worldInfo.world_names)) return [...worldInfo.world_names];
        return [...document.querySelectorAll('#world_info option')]
            .filter((option) => option.value !== '')
            .map((option) => option.textContent || '');
    };

    // 全局选择、角色绑定和聊天元数据彼此独立，不用界面选中状态推断全局。
    const globalNames = () => new Set(Array.isArray(worldInfo.selected_world_info) ? worldInfo.selected_world_info : []);

    const getChatId = (context = globalThis.SillyTavern?.getContext?.()) => script.getCurrentChatId?.() ?? context?.chatId;
    const isOpenChat = (id) => id !== undefined && id !== null && id !== '';
    const characterFile = (avatar) => getCharaFilename?.(null, { manualAvatarKey: avatar }) ?? avatar.replace(/\.[^/.]+$/, '');
    const characterName = (character) => character.name || character.data?.name || characterFile(character.avatar);

    function getChatContext() {
        const context = globalThis.SillyTavern?.getContext?.();
        const chatId = getChatId(context);
        const characters = script.characters ?? context?.characters ?? [];
        const currentId = script.this_chid ?? context?.characterId;
        // 群聊的聊天书保留为当前聊天绑定，但不归到某个发言角色名下。
        const current = isOpenChat(chatId) && !context?.groupId ? characters[currentId] : null;
        return { chatId, characters, current, messages: script.chat ?? context?.chat,
            metadata: script.chat_metadata ?? context?.chatMetadata };
    }

    function getCharacterSearch(query) {
        const { chatId, characters, current } = getChatContext();
        const targets = characters.filter((character) => character?.avatar && searchKey(characterName(character)).includes(query))
            .map((character) => ({ avatar: character.avatar, name: characterName(character) }));
        return { targets, currentAvatar: current?.avatar, currentChat: chatId };
    }

    function getBindings() {
        const names = worldNames();
        const globals = globalNames();
        const { chatId, characters, current, metadata } = getChatContext();
        const chatBook = isOpenChat(chatId) ? metadata?.[worldInfo.METADATA_KEY ?? 'world_info'] : null;
        const known = new Map(names.map((name) => [name, {
            name, global: globals.has(name), characters: [], currentCharacter: false,
            chatName: name === chatBook ? String(chatId) : '',
        }]));
        const lore = Array.isArray(worldInfo.world_info?.charLore) ? worldInfo.world_info.charLore : [];
        const extrasByFile = new Map(lore.filter((item) => item && Array.isArray(item.extraBooks))
            .map(({ name, extraBooks }) => [name, new Set(extraBooks)]));

        for (const character of characters) {
            const avatar = character?.avatar;
            if (!avatar) continue;
            const file = characterFile(avatar);
            // 原版角色卡的直接绑定和附加绑定都归为「角色书」。
            const main = character.data?.extensions?.world;
            const extras = extrasByFile.get(file);
            const books = new Set(extras);
            if (main) books.add(main);
            if (character === current && chatBook) books.add(chatBook);
            for (const name of books) {
                const binding = known.get(name);
                if (!binding) continue;
                const roleBook = name === main || Boolean(extras?.has(name));
                const isCurrentCharacter = character === current;
                binding.characters.push({
                    avatar,
                    name: characterName(character),
                    roleBook,
                    chatBook: isCurrentCharacter && name === chatBook,
                });
                if (isCurrentCharacter && roleBook) binding.currentCharacter = true;
            }
        }
        return known;
    }

    // 直写 charLore 的兜底，逻辑与原版 updateAuxBooks 保持一致。
    function writeCharLore(file, books) {
        if (!worldInfo.world_info) return;
        const charLore = worldInfo.world_info.charLore ?? [];
        const index = charLore.findIndex((item) => item?.name === file);
        if (!books.length) {
            if (index !== -1) charLore.splice(index, 1);
        } else if (index === -1) {
            charLore.push({ name: file, extraBooks: books });
        } else {
            charLore[index] = { ...charLore[index], extraBooks: books };
        }
        Object.assign(worldInfo.world_info, { charLore });
        script.saveSettingsDebounced?.();
    }

    // 角色书：主绑定槽位空着就走原版的主角色书，否则追加为附加绑定，避免覆盖已有主绑定。
    async function setCharacterBook(name, enabled) {
        const { current } = getChatContext();
        if (!current?.avatar) return null;
        if (script.menu_type === 'create') throw new Error('请先关闭角色创建面板，再绑定角色书');
        const file = characterFile(current.avatar);
        const primary = current.data?.extensions?.world || '';
        const extras = new Set((Array.isArray(worldInfo.world_info?.charLore) ? worldInfo.world_info.charLore : [])
            .find((item) => item?.name === file)?.extraBooks ?? []);
        const bound = primary === name || extras.has(name);
        if (enabled === bound) return bound;

        if (enabled) {
            if (!primary && typeof worldInfo.charUpdatePrimaryWorld === 'function') {
                await worldInfo.charUpdatePrimaryWorld(name);
            } else if (typeof worldInfo.charUpdateAddAuxWorld === 'function') {
                await worldInfo.charUpdateAddAuxWorld(current.avatar, name);
            } else {
                return null;
            }
        } else {
            if (primary === name) {
                if (typeof worldInfo.charUpdatePrimaryWorld !== 'function') return null;
                await worldInfo.charUpdatePrimaryWorld('');
            }
            if (extras.has(name)) {
                const nextBooks = [...extras].filter((book) => book !== name);
                if (typeof worldInfo.charSetAuxWorlds === 'function') worldInfo.charSetAuxWorlds(file, nextBooks);
                else writeCharLore(file, nextBooks);
            }
        }
        // 以重新读取的绑定结果为准，防止界面和原版状态不一致。
        return Boolean(getBindings().get(name)?.currentCharacter);
    }

    // 聊天书：写入当前聊天的元数据并落盘，同时同步原版聊天书按钮的点亮状态。
    async function setChatBook(name, enabled) {
        const context = globalThis.SillyTavern?.getContext?.();
        const chatId = getChatId(context);
        if (!isOpenChat(chatId)) return null;
        const metadata = script.chat_metadata ?? context?.chatMetadata;
        const key = worldInfo.METADATA_KEY ?? 'world_info';
        const save = script.saveMetadata ?? script.saveChatConditional;
        if (!metadata || typeof metadata !== 'object' || typeof save !== 'function') return null;
        const bound = metadata[key] === name;
        if (enabled === bound) return bound;
        if (enabled) metadata[key] = name;
        else delete metadata[key];
        try {
            await save();
        } catch (error) {
            console.warn('[WBV] 保存聊天书绑定失败', error);
        }
        globalThis.jQuery?.('.chat_lorebook_button').toggleClass('world_set', Boolean(metadata[key]));
        return metadata[key] === name;
    }

    const editorSelect = () => document.getElementById('world_editor_select');

    // 书架选书、打开书页、读取目录只读数据，不改原版下拉框、分页或搜索状态。
    async function openBook(name) {
        return await worldInfo.loadWorldInfo(name);
    }

    async function availableName(value, previous) {
        const input = value.trim();
        if (!input) throw new Error('请输入世界书名称');
        if (input === previous) return null;
        const name = await getSanitizedFilename(input);
        if (!name || name === '.' || name === '..') throw new Error('这个名称不可用，请换一个');
        if (worldNames().some((existing) => equalsIgnoreCaseAndAccents(existing, name))) {
            throw new Error('已有同名世界书，请换一个名称');
        }
        return name;
    }

    // 只替换这次书架操作对应的输入/确认；真正的改名、删除和导入仍由宿主处理。
    // 这样不会丢失宿主对全局启用、角色/人物设定关联及导入格式的处理。
    async function withShelfDialogs({ input, confirm }, operation) {
        const originalInput = Popup.show.input;
        const originalConfirm = Popup.show.confirm;
        const mountedRoot = root;
        const routedInput = (header, text, value, options) => {
            if (!input || header !== input.header) return originalInput(header, text, value, options);
            if (root !== mountedRoot || !root) return null;
            return input.open(value);
        };
        const routedConfirm = async (header, text, options) => {
            const dialog = confirm?.(header, text);
            if (!dialog) return await originalConfirm(header, text, options);
            if (!root || root !== mountedRoot) return POPUP_RESULT.CANCELLED;
            // auto：用户已在书架弹窗里确认过（如随角色批量删书），不再二次弹窗。
            const answer = dialog.auto ? true : await confirmDialog(dialog);
            dialog.onAnswer?.(answer);
            return answer ? POPUP_RESULT.AFFIRMATIVE : POPUP_RESULT.NEGATIVE;
        };
        if (input) Popup.show.input = routedInput;
        if (confirm) Popup.show.confirm = routedConfirm;
        try {
            return await operation();
        } finally {
            if (Popup.show.input === routedInput) Popup.show.input = originalInput;
            if (Popup.show.confirm === routedConfirm) Popup.show.confirm = originalConfirm;
        }
    }

    function selectedNativeBook() {
        const value = editorSelect()?.value;
        return value ? worldNames()[Number(value)] || '' : '';
    }

    async function preserveNativeEditor(operation, { forceRestore = false, renamedBook } = {}) {
        const previous = selectedNativeBook();
        const search = document.getElementById('world_info_search');
        const previousSearch = search?.value;
        const session = shelfSession;
        try {
            return await operation(() => session === shelfSession);
        } finally {
            const select = editorSelect();
            if (select && session === shelfSession) {
                const names = worldNames();
                const restored = names.includes(previous) ? previous : renamedBook?.(previous);
                const index = names.indexOf(restored);
                const value = index < 0 ? '' : String(index);
                const searchChanged = search && search.value !== previousSearch;
                if (forceRestore || select.value !== value || searchChanged) {
                    select.value = value;
                    try {
                        globalThis.jQuery?.(select).trigger('change.select2');
                        await worldInfo.showWorldEditor(index < 0 ? null : restored);
                        if (searchChanged && session === shelfSession) {
                            search.value = previousSearch;
                            search.dispatchEvent(new Event('input', { bubbles: true }));
                        }
                    } catch (error) {
                        console.warn('[WBV] 恢复原版编辑器失败', error);
                    }
                }
            }
        }
    }

    async function withNativeEditor(name, operation, renamedBook) {
        if (!worldNames().includes(name) || !editorSelect() || !globalThis.jQuery) {
            throw new Error('找不到原版世界书操作');
        }
        // 原版按钮由 showWorldEditor 绑定；不改下拉选项、不触发 change 重置搜索。
        return preserveNativeEditor(async (isCurrent) => {
            await worldInfo.showWorldEditor(name);
            if (isCurrent()) return await operation();
        }, { forceRestore: true, renamedBook });
    }

    function runWorldAction(id) {
        return globalThis.jQuery(document.getElementById(id)).triggerHandler('click');
    }

    async function readBook(name, { allowEmpty = false } = {}) {
        if (!worldNames().includes(name)) throw new Error('世界书已不存在');
        worldInfo.worldInfoCache?.delete(name);
        const data = await worldInfo.loadWorldInfo(name);
        if (allowEmpty && data && typeof data === 'object' && data.entries == null) return { ...data, entries: {} };
        if (!data?.entries || typeof data.entries !== 'object') throw new Error('无法读取世界书条目');
        return data;
    }

    async function saveAndVerifyBook(name, data, verify) {
        let saved;
        try {
            await worldInfo.saveWorldInfo(name, data, true);
            // 原版先写缓存；必须绕开缓存重新读取，不能把缓存命中当作保存成功。
            saved = await readBook(name);
            if (!verify(saved)) throw new Error('重新读取时未找到已保存的更改');
        } catch (error) {
            worldInfo.worldInfoCache?.delete(name);
            throw error;
        }
        noteOwnEdit(name);
        if (editorSelect()?.value === String(worldNames().indexOf(name))) {
            try {
                await worldInfo.showWorldEditor(name);
            } catch (error) {
                console.warn('[WBV] 世界书已保存，原版目录刷新失败', error);
            }
        }
        return saved;
    }

    const account = () => getAccountHandle?.() ?? 'default-user';
    const historyBeforeSave = (name, before, after, uids, reason) => recordEntryVersions(account(), name, before, after, uids, reason);
    const historyCleanupError = () => { if (shelfIsActive()) toast('世界书已更新，但本机历史未能整理'); };
    const cleanHistory = (name, target) => updateEntryHistoryBook(account(), name, target).catch(historyCleanupError);
    const cleanUids = (name, uids) => forgetEntryVersions(account(), name, uids).catch(historyCleanupError);

    const adapter = {
        countTokens: getTokenCountAsync,
        getAccountHandle,
        onHeatUsage(callback) {
            const source = script.eventSource;
            const type = script.event_types?.MESSAGE_SENT;
            if (!type || typeof source?.on !== 'function' || typeof source.removeListener !== 'function') return null;
            const countedMessages = new WeakSet();
            const onSend = (messageId) => {
                const { current, messages, metadata } = getChatContext();
                // 只统计与单个角色的聊天，不把群聊成员的书归给任意角色。
                if (!current || !Array.isArray(messages) || !/^\d+$/.test(String(messageId))) return;
                const message = messages[messageId];
                if (message?.is_user !== true || message.is_system || countedMessages.has(message)) return;
                countedMessages.add(message);

                // 在发送时读取即时绑定，同一本书同时属于多个来源也只算一次。
                const books = globalNames();
                books.add(metadata?.[worldInfo.METADATA_KEY ?? 'world_info']);
                books.add(current.data?.extensions?.world);
                const lore = worldInfo.world_info?.charLore;
                if (current.avatar && Array.isArray(lore)) {
                    const file = characterFile(current.avatar);
                    for (const item of lore) {
                        if (item?.name !== file || !Array.isArray(item.extraBooks)) continue;
                        for (const name of item.extraBooks) books.add(name);
                    }
                }
                const known = new Set(worldNames());
                for (const name of books) if (typeof name !== 'string' || !name || !known.has(name)) books.delete(name);
                if (books.size) callback(books);
            };
            source.on(type, onSend);
            return () => source.removeListener(type, onSend);
        },
        onTokenizerChanged(callback) {
            const source = script.eventSource;
            const types = script.event_types || {};
            const signature = () => {
                const context = globalThis.SillyTavern?.getContext?.();
                return JSON.stringify([script.main_api, script.online_status, context?.powerUserSettings?.tokenizer,
                    getTokenizerModel?.()]);
            };
            let previous;
            try { previous = signature(); } catch { /* 部分旧版宿主初始化时还未选定模型 */ }
            const changed = () => {
                let next;
                try { next = signature(); } catch { /* 无法识别配置时直接刷新 */ }
                if (next !== undefined && next === previous) return;
                previous = next;
                callback();
            };
            const events = new Set([types.SETTINGS_UPDATED, types.MAIN_API_CHANGED,
                types.CHATCOMPLETION_MODEL_CHANGED, types.CHATCOMPLETION_SOURCE_CHANGED, types.TEXT_COMPLETION_SETTINGS_READY,
                types.ONLINE_STATUS_CHANGED].filter(Boolean));
            for (const type of events) source?.on?.(type, changed);
            cleanup.push(() => { for (const type of events) source?.removeListener?.(type, changed); });
        },
        readBook,

        async getEntryVersions(name, uid) {
            const data = await readBook(name);
            const current = entryVersionData(data, uid);
            return current && { current, versions: await readEntryVersions(account(), name, uid, current) };
        },

        async restoreEntry(name, uid, expected, target) {
            const current = await readBook(name);
            if (!sameEntryValue(entryVersionData(current, uid), expected)) return null;
            if (sameEntryValue(expected, target)) return current;
            const data = structuredClone(current);
            data.entries[uid] = structuredClone(target.entry);
            const { originals, index } = originalEntryPosition(data, uid);
            if (target.original !== null) {
                if (index >= 0) originals[index] = structuredClone(target.original);
                else {
                    data.originalData ??= {};
                    data.originalData.entries ??= [];
                    data.originalData.entries.push(structuredClone(target.original));
                }
            } else if (index >= 0) originals.splice(index, 1);
            await historyBeforeSave(name, current, data, [uid], 'restore');
            return await saveAndVerifyBook(name, data, (saved) => sameEntryValue(entryVersionData(saved, uid), target));
        },

        async replaceText(name, { find, value, includeTitles, plan }) {
            const current = await readBook(name);
            const latest = planTextReplacement(current, find, value, includeTitles);
            if (JSON.stringify(latest) !== JSON.stringify(plan) || !latest.changes.length) return null;
            const data = structuredClone(current);
            for (const { uid, after } of latest.changes) {
                const entry = data.entries[uid];
                Object.assign(entry, after);
                syncOriginalEntryPatch(data, uid, Object.entries(after));
            }
            await historyBeforeSave(name, current, data, latest.changes.map(({ uid }) => uid), 'replace');
            return await saveAndVerifyBook(name, data, (saved) => latest.changes.every(({ uid, after }) =>
                Object.entries(after).every(([field, value]) => saved.entries[uid]?.[field] === value)));
        },

        async copyEntries(name, target, uids) {
            if (name === target) throw new Error('目标不能是当前世界书');
            const [source, destination] = await Promise.all([readBook(name), readBook(target)]);
            const data = structuredClone(destination);
            const used = new Set(Object.keys(data.entries));
            const copied = [];
            for (const sourceUid of new Set(uids)) {
                const entry = Object.hasOwn(source.entries, sourceUid) && source.entries[sourceUid];
                if (!entry) throw new Error('所选条目已不存在');
                const newUid = worldInfo.createWorldInfoEntry(target, data)?.uid;
                if (newUid == null || used.has(String(newUid)) || !Object.hasOwn(data.entries, newUid)) {
                    throw new Error('无法分配目标条目 UID');
                }
                used.add(String(newUid));
                // 保留所有原版字段及扩展字段（包括 order），只更换目标书内的 UID。
                data.entries[newUid] = { ...structuredClone(entry), uid: newUid };
                if (Array.isArray(source.originalData?.entries) && Array.isArray(data.originalData?.entries)) {
                    const original = source.originalData.entries.find((item) => item && String(item.uid ?? item.id) === sourceUid);
                    if (original) {
                        const savedOriginal = structuredClone(original);
                        if (Object.hasOwn(savedOriginal, 'uid')) savedOriginal.uid = newUid;
                        if (Object.hasOwn(savedOriginal, 'id')) savedOriginal.id = newUid;
                        data.originalData.entries.push(savedOriginal);
                    }
                }
                copied.push({ sourceUid, uid: String(newUid) });
            }
            if (copied.length) {
                await saveAndVerifyBook(target, data, (saved) => copied.every(({ uid }) =>
                    JSON.stringify(saved.entries[uid]) === JSON.stringify(data.entries[uid])));
                await cleanUids(target, copied.map(({ uid }) => uid));
            }
            return copied;
        },

        async insertFavoriteEntries(name, items) {
            const current = await readBook(name, { allowEmpty: true });
            if (Array.isArray(current.entries)) throw new Error('无法读取世界书条目');
            const selected = items.map(({ entry, original }) => ({ before: null, after: { entry, original } }));
            // 复用原有「新增条目」合并流程：分配全新 UID 和目录索引，保留收藏条目的插入顺序等字段。
            const { data, added } = applyImportMerge(name, current, selected, worldInfo);
            const saved = await saveAndVerifyBook(name, data, (book) => added.every((uid) =>
                sameEntryValue(entryVersionData(book, uid), entryVersionData(data, uid))));
            // 宿主可能重用此前已删除的 UID；新副本不能继承该 UID 旧有的来源星标。
            relinkFavoriteOrigins(name, { removeUids: new Set(added) });
            await cleanUids(name, added);
            return { data: saved, added };
        },

        async moveEntries(name, target, uids) {
            if (name === target) throw new Error('目标不能是当前世界书');
            const [source, destination] = await Promise.all([readBook(name), readBook(target)]);
            const data = structuredClone(destination);
            const used = new Set(Object.keys(data.entries));
            const moved = [];
            for (const sourceUid of new Set(uids)) {
                const entry = Object.hasOwn(source.entries, sourceUid) && source.entries[sourceUid];
                if (!entry) throw new Error('所选条目已不存在');
                const newUid = worldInfo.createWorldInfoEntry(target, data)?.uid;
                if (newUid == null || used.has(String(newUid)) || !Object.hasOwn(data.entries, newUid)) {
                    throw new Error('无法分配目标条目 UID');
                }
                used.add(String(newUid));
                data.entries[newUid] = { ...structuredClone(entry), uid: newUid };
                if (Array.isArray(source.originalData?.entries) && Array.isArray(data.originalData?.entries)) {
                    const original = source.originalData.entries.find((item) => item && String(item.uid ?? item.id) === sourceUid);
                    if (original) {
                        const savedOriginal = structuredClone(original);
                        if (Object.hasOwn(savedOriginal, 'uid')) savedOriginal.uid = newUid;
                        if (Object.hasOwn(savedOriginal, 'id')) savedOriginal.id = newUid;
                        data.originalData.entries.push(savedOriginal);
                    }
                }
                moved.push({ sourceUid, uid: String(newUid) });
            }
            if (!moved.length) return { moved, sourceData: source };
            await saveAndVerifyBook(target, data, (saved) => moved.every(({ uid }) =>
                JSON.stringify(saved.entries[uid]) === JSON.stringify(data.entries[uid])));
            // 迁移与复制的区别：目标书新增同一条目后，源世界书里的原条目要被移除。
            const remaining = structuredClone(source);
            const removed = new Set(moved.map(({ sourceUid }) => sourceUid));
            for (const sourceUid of removed) delete remaining.entries[sourceUid];
            if (Array.isArray(remaining.originalData?.entries)) {
                remaining.originalData.entries = remaining.originalData.entries.filter(
                    (item) => !item || !removed.has(String(item.uid ?? item.id)));
            }
            await saveAndVerifyBook(name, remaining, (saved) => moved.every(({ sourceUid }) =>
                !Object.hasOwn(saved.entries || {}, sourceUid)));
            relinkFavoriteOrigins(name, { removeUids: removed });
            await cleanUids(target, moved.map(({ uid }) => uid));
            return { moved, sourceData: remaining };
        },

        dispose() {
            observer?.disconnect();
            drawerObserver?.disconnect();
            observer = null;
            drawerObserver = null;
            for (const unsubscribe of cleanup.splice(0)) unsubscribe();
        },

        async getBooks() {
            return worldNames().map((name) => ({ name }));
        },

        getBindings,
        getCharacterSearch,
        getCharacterImageUrl(avatar) {
            if (!avatar) return '';
            try {
                if (typeof getThumbnailUrl === 'function') return getThumbnailUrl('avatar', avatar);
            } catch (error) {
                console.warn('[WBV] 生成角色卡图地址失败', error);
            }
            return `/characters/${encodeURIComponent(avatar)}`;
        },
        loadCharacterChatBooks,
        // 只扫描角色单聊，用于识别所有角色书/聊天书的归属；群聊聊天书没有对应角色卡图。
        async loadChatBookOwners(signal) {
            const request = { ...getCharacterSearch(''), signal };
            const result = await loadCharacterChatBooks(request.targets, request);
            return { books: result?.books ?? new Map(), failed: Boolean(result?.failed) };
        },
        async loadShelfChatBooks(signal) {
            const context = globalThis.SillyTavern?.getContext?.();
            const currentGroup = context?.groupId;
            const request = { ...getCharacterSearch(''), signal };
            const [single, group] = await Promise.allSettled([
                loadCharacterChatBooks(request.targets, request),
                loadGroupChatBooks(context?.groups, { currentGroup, currentChat: request.currentChat, signal }),
            ]);
            return {
                names: new Set([...(single.value?.books.keys() ?? []), ...(group.value?.names ?? [])]),
                failed: single.status === 'rejected' || group.status === 'rejected' || Boolean(single.value?.failed || group.value?.failed),
            };
        },
        hasCurrentChat: () => isOpenChat(getChatId()),
        hasCurrentCharacter: () => Boolean(getChatContext().current),
        setCharacterBook,
        setChatBook,

        async setEnabled(name, enabled) {
            const target = document.getElementById('world_info');
            const names = worldNames();
            const globals = globalNames();
            if (!target || !Array.isArray(worldInfo.selected_world_info)) return globals.has(name);
            const options = [...target.options].filter((item) => item.value !== '');
            const nameOf = (option) => names[Number(option.value)] ?? option.textContent;
            if (!options.some((option) => nameOf(option) === name)) return globals.has(name);
            for (const option of options) {
                const optionName = nameOf(option);
                option.selected = optionName === name ? Boolean(enabled) : globals.has(optionName);
            }
            target.dispatchEvent(new Event('change', { bubbles: true }));
            return globalNames().has(name);
        },

        async openBook(name) {
            return await openBook(name);
        },

        async refreshBook(name) {
            if (worldInfo.worldInfoCache?.has(name)) {
                worldInfo.worldInfoCache.delete(name);
            }
            return await openBook(name);
        },

        async toggleEntry(name, uid) {
            const current = await readBook(name);
            if (!entryVersionData(current, uid)) return current;
            const data = structuredClone(current);
            const entry = data.entries[uid];
            entry.disable = !entry.disable;
            syncOriginalEntryPatch(data, uid, [['disable', entry.disable]]);
            await historyBeforeSave(name, current, data, [uid], 'toggle');
            return await saveAndVerifyBook(name, data, (saved) => sameEntryValue(entryVersionData(saved, uid), entryVersionData(data, uid)));
        },

        async updateEntries(name, uids, patch) {
            const current = await readBook(name);
            const data = structuredClone(current);
            const updatedUids = [];
            const changedUids = [];
            const fields = Object.entries(patch);
            for (const uid of new Set(uids)) {
                if (!entryVersionData(data, uid)) continue;
                const entry = data.entries[uid];
                updatedUids.push(uid);
                if (fields.every(([field, value]) => sameEntryValue(entry[field], value))) continue;
                changedUids.push(uid);
                Object.assign(entry, patch);
                syncOriginalEntryPatch(data, uid, fields);
            }
            if (!changedUids.length) return { data: current, updatedUids };
            await historyBeforeSave(name, current, data, changedUids, 'batch');
            const saved = await saveAndVerifyBook(name, data, (book) => changedUids.every((uid) =>
                sameEntryValue(entryVersionData(book, uid), entryVersionData(data, uid))));
            return { data: saved, updatedUids };
        },

        /** 仅当已保存版本实际改变时创建一次快照。 */
        async saveEntry(name, uid, patch) {
            const current = await readBook(name);
            const previous = entryVersionData(current, uid);
            if (!previous) return null;
            const changes = Object.entries(patch).filter(([key, value]) => !sameEntryValue(previous.entry[key], value));
            if (!changes.length) return current;
            const data = structuredClone(current);
            Object.assign(data.entries[uid], Object.fromEntries(changes));
            syncOriginalEntryPatch(data, uid, changes);
            await historyBeforeSave(name, current, data, [uid], 'edit');
            return await saveAndVerifyBook(name, data, (saved) => sameEntryValue(entryVersionData(saved, uid), entryVersionData(data, uid)));
        },

        async deleteEntry(name, uid) {
            const current = await readBook(name);
            if (!current.entries[uid]) return null;
            const data = structuredClone(current);
            delete data.entries[uid];
            const saved = await saveAndVerifyBook(name, data, (book) => !Object.hasOwn(book.entries, uid));
            relinkFavoriteOrigins(name, { removeUids: new Set([String(uid)]) });
            return saved;
        },

        async createBook() {
            const name = await promptDialog({
                title: '创建世界书', text: '给新世界书起个名字。', confirm: '创建',
                value: worldInfo.getFreeWorldName(), validate: (value) => availableName(value),
            });
            if (!name) return;
            if (!await preserveNativeEditor(() => worldInfo.createNewWorldInfo(name))) throw new Error('创建世界书失败');
            if (!worldNames().includes(name)) throw new Error('没有找到新建的世界书');
            toast(`已创建「${name}」`);
            return name;
        },

        async importBook(file) {
            if (!/\.(json|png)$/i.test(file.name)) throw new ImportReviewError('请选择 JSON 或 PNG 世界书文件');
            if (/\.png$/i.test(file.name) && !file.name.endsWith('.png')) {
                file = new File([file], file.name.replace(/\.png$/i, '.png'), { type: file.type });
            }
            const session = shelfSession;
            const active = () => session === shelfSession && shelfIsActive();
            const allowPreview = shelfPromptEnabled('askImportPreview');
            const compare = shelfPromptEnabled('compareDuplicateImport');
            const choice = allowPreview ? await chooseImportPreview(file) : 'skip';
            if (!active() || choice === 'cancel') return;
            const name = await getSanitizedFilename(file.name.replace(/\.[^.]+$/, ''));
            if (!active()) return;
            if (!name || name === '.' || name === '..') throw new ImportReviewError('文件名不可用，请改名后再导入');
            let incoming;
            const getIncoming = async () => {
                try {
                    return incoming ??= await decodeImportBook(file, worldInfo, extractDataFromPng);
                } catch (error) {
                    console.warn('[WBV] 读取导入文件失败', error);
                    throw new ImportReviewError('无法预览或对比该文件，请检查是否为有效的 JSON 或 PNG 世界书');
                }
            };
            if (choice === 'preview') {
                const parsed = await getIncoming();
                if (!active() || !await importPreviewDialog(file, parsed) || !active()) return;
            }
            const namesBefore = worldNames();
            const existing = namesBefore.find((other) => other === name)
                ?? namesBefore.find((other) => equalsIgnoreCaseAndAccents(other, name));
            if (existing && compare) {
                const parsed = await getIncoming();
                const snapshot = structuredClone(await readBook(existing));
                if (!active()) return;
                const selected = await mergeReviewDialog(existing, planImportMerge(snapshot, parsed));
                if (!active() || !selected?.length) return;
                if (readerChanges.has(existing) || creatingEntries.has(existing) || otherReaderWrites.has(existing)) {
                    throw new ImportReviewError('该世界书正在保存，请稍后重新导入');
                }
                otherReaderWrites.add(existing);
                try {
                    const latest = await readBook(existing);
                    if (!active()) return;
                    if (!sameEntryValue(snapshot, latest)) throw new ImportReviewError('对比期间原书已被修改，请重新导入再对比');
                    const { data, added, modified } = applyImportMerge(existing, latest, selected, worldInfo);
                    if (modified.length) {
                        try { await historyBeforeSave(existing, latest, data, modified, 'merge'); }
                        catch { throw new ImportReviewError('未能记录修改前的条目历史，本次合并未写入'); }
                    }
                    if (!active()) return;
                    await saveAndVerifyBook(existing, data, (saved) => sameEntryValue(saved.entries, data.entries)
                        && sameEntryValue(saved.originalData, data.originalData));
                    if (added.length) await cleanUids(existing, added);
                    if (active()) toast(`已合并到「${existing}」：新增 ${added.length} 条，修改 ${modified.length} 条`);
                    return { name: existing, isNew: false };
                } finally {
                    otherReaderWrites.delete(existing);
                }
            }
            // PNG 的内嵌世界书不直接向服务端上传图片；交给原版导入的是已解包的 JSON。
            const nativeFile = /\.png$/i.test(file.name)
                ? new File([JSON.stringify(await getIncoming())], file.name.replace(/\.png$/i, '.json'), { type: 'application/json' })
                : file;
            if (!active()) return;
            let confirmed = false;
            const result = await preserveNativeEditor(() => withShelfDialogs({ confirm: (header, text) => header === 'World Info Import' ? {
                title: '覆盖世界书', text: document.createRange().createContextualFragment(text).textContent,
                confirm: '覆盖', danger: true, onAnswer: (answer) => { confirmed = answer; },
            } : null }, () => worldInfo.importWorldInfo(nativeFile)));
            if (!active() || result === false) return;
            const namesAfter = worldNames();
            if (existing && !confirmed) return;
            const imported = namesAfter.includes(name) ? name
                : namesAfter.find((other) => !namesBefore.includes(other) && equalsIgnoreCaseAndAccents(other, name));
            if (!imported) return;
            worldInfo.worldInfoCache?.delete(imported);
            return { name: imported, isNew: !existing && !namesBefore.includes(imported) };
        },

        async exportBook(name) {
            const session = shelfSession;
            const data = await worldInfo.loadWorldInfo(name);
            if (!data || session !== shelfSession) return;
            const file = new Blob([JSON.stringify(data)], { type: 'application/json' });
            const url = URL.createObjectURL(file);
            try {
                const link = document.createElement('a');
                link.href = url;
                link.download = `${name}.json`;
                link.click();
            } finally {
                URL.revokeObjectURL(url);
            }
        },

        async renameBook(name) {
            let renamed;
            await withNativeEditor(name, () => withShelfDialogs({
                input: {
                    header: 'Rename World Info',
                    open: async () => {
                        renamed = await promptDialog({
                            title: '重命名世界书', text: `为「${name}」输入新名称。`, value: name, confirm: '保存',
                            validate: (value) => availableName(value, name),
                        });
                        if (renamed) state.pendingRename = { from: name, to: renamed };
                        return renamed;
                    },
                },
                confirm: (header, text) => header === translate('World/Lorebook renamed!') ? {
                    title: '更新角色关联',
                    text: document.createRange().createContextualFragment(text).textContent,
                    confirm: '更新关联',
                } : null,
            }, () => runWorldAction('world_popup_name_button')), (previous) => previous === name ? renamed : undefined);
            if (!renamed) return;
            const names = worldNames();
            if (!names.includes(renamed) || names.includes(name)) throw new Error('世界书重命名未完成');
            await cleanHistory(name, renamed);
            toast(`已重命名为「${renamed}」`);
            return renamed;
        },

        async duplicateBook(name) {
            const copy = await promptDialog({
                title: '复制世界书', text: `为「${name}」的副本输入名称。`, confirm: '复制',
                value: worldInfo.getFreeWorldName(name), validate: (value) => availableName(value),
            });
            if (!copy) return;
            const data = await worldInfo.loadWorldInfo(name);
            if (!data) throw new Error('无法读取原世界书');
            await worldInfo.saveWorldInfo(copy, data, true);
            await worldInfo.updateWorldInfoList();
            if (!worldNames().includes(copy)) throw new Error('没有找到复制的世界书');
            toast(`已复制为「${copy}」`);
            return copy;
        },

        async deleteBook(name, { confirmed = false, silent = false } = {}) {
            // 书可能已被宿主自行删除（如 TauriTavern 的孤儿书清理），幂等返回，不报错。
            if (!worldNames().includes(name)) return;
            // 角色被删后编辑表单的 #character_world 可能仍指着这本书；原版 deleteWorldInfo
            // 见状会走「保存当前角色」流程，对已不存在的角色报「角色不存在」甚至把角色写回磁盘。
            // 无当前角色时先静默清掉残留值（不触发 change），有当前角色时保留原版解绑流程。
            const characterWorld = document.getElementById('character_world');
            if (characterWorld && characterWorld.value === name
                && script.menu_type !== 'create' && !getChatContext().current) {
                characterWorld.value = '';
            }
            let accepted = false;
            await withNativeEditor(name, () => withShelfDialogs({ confirm: (header) => header === `Delete the World/Lorebook: "${name}"?` ? {
                title: '删除世界书', text: `确定删除「${name}」吗？此操作不能撤销。`, confirm: '删除', danger: true,
                auto: confirmed,
                onAnswer: (answer) => { accepted = answer; },
            } : null }, () => runWorldAction('world_popup_delete')));
            if (!accepted) return;
            if (worldNames().includes(name)) throw new Error('世界书删除未完成');
            forgetHeatBook(name);
            relinkFavoriteOrigins(name);
            await cleanHistory(name);
            if (!silent) toast(`已删除「${name}」`);
        },

        async newEntry(name) {
            const current = await worldInfo.loadWorldInfo(name);
            if (!current || (current.entries != null && (typeof current.entries !== 'object' || Array.isArray(current.entries)))) {
                throw new Error('无法读取世界书条目');
            }
            // 使用原版 API 的默认字段和 UID 规则，不依赖隐藏的 DOM 按钮或延时。
            const data = structuredClone(current);
            data.entries ??= {};
            const before = new Set(Object.keys(data.entries));
            const entry = worldInfo.createWorldInfoEntry(name, data);
            const uid = entry?.uid;
            if (uid == null || before.has(String(uid)) || !Object.hasOwn(data.entries, uid)) {
                throw new Error('原版未返回新的条目 UID');
            }
            let saved;
            try {
                await worldInfo.saveWorldInfo(name, data, true);
                // saveWorldInfo 先更新缓存，不能把缓存命中当成后端保存成功。
                worldInfo.worldInfoCache?.delete(name);
                saved = await worldInfo.loadWorldInfo(name);
                if (!saved?.entries?.[uid]) throw new Error('重新读取时未找到新条目');
            } catch (error) {
                worldInfo.worldInfoCache?.delete(name);
                throw error;
            }
            if (editorSelect()?.value === String(worldNames().indexOf(name))) {
                try {
                    await worldInfo.showWorldEditor(name);
                } catch (error) {
                    console.warn('[WBV] 新条目已保存，原版目录刷新失败', error);
                }
            }
            noteOwnEdit(name);
            await cleanUids(name, [uid]);
            return { data: saved, uid: String(uid) };
        },

        onBooksChanged(callback) {
            const target = document.getElementById('world_info');
            if (target && !observer) {
                observer = new MutationObserver(() => callback());
                observer.observe(target, { childList: true, subtree: true });
            }
        },

        onBindingsChanged(callback) {
            let timer;
            let historyDirty = false;
            const schedule = () => {
                clearTimeout(timer);
                // 等原版 change 处理器写完聊天元数据，再读取三个绑定来源。
                timer = setTimeout(() => {
                    const refreshHistory = historyDirty;
                    historyDirty = false;
                    callback({ refreshHistory });
                }, 0);
            };
            const scheduleHistory = () => {
                historyDirty = true;
                schedule();
            };
            const onChange = (event) => {
                if (event.target?.matches?.('#world_info, .chat_world select, .chat_world_info_selector')) schedule();
            };
            const types = script.event_types ?? {};
            const source = script.eventSource;
            const events = [types.APP_READY, types.CHARACTER_EDITED, types.CHARACTER_PAGE_LOADED,
                types.CHARACTER_DELETED, types.WORLDINFO_SETTINGS_UPDATED, types.SETTINGS_UPDATED].filter(Boolean);
            const historyEvents = [types.CHAT_CHANGED, types.CHAT_RENAMED, types.CHAT_CREATED, types.CHAT_DELETED,
                types.GROUP_CHAT_CREATED, types.GROUP_CHAT_DELETED, types.GROUP_UPDATED].filter(Boolean);
            for (const type of events) source?.on?.(type, schedule);
            for (const type of historyEvents) source?.on?.(type, scheduleHistory);
            document.addEventListener('change', onChange, true);
            // 原版也可以通过命令建立聊天书，只改变聊天书图标而不触发选择框。
            const chatIcons = new MutationObserver(schedule);
            for (const icon of document.querySelectorAll('.chat_lorebook_button')) {
                chatIcons.observe(icon, { attributes: true, attributeFilter: ['class'] });
            }
            return () => {
                clearTimeout(timer);
                for (const type of events) source?.removeListener?.(type, schedule);
                for (const type of historyEvents) source?.removeListener?.(type, scheduleHistory);
                document.removeEventListener('change', onChange, true);
                chatIcons.disconnect();
            };
        },

        onRecentEdit(callback) {
            onStoredEdit = callback;
            const type = script.event_types?.WORLDINFO_UPDATED;
            const source = script.eventSource;
            const controller = new AbortController();
            const onUpdate = async (name, data) => {
                if (!data?.entries || !worldNames().includes(name) || state.pendingRename?.to === name
                    || creatingEntries.has(name) || readerChanges.has(name) || otherReaderWrites.has(name)) return;
                const time = Date.now();
                try {
                    // ST 可能发送保存事件但不检查 HTTP 状态；读磁盘确认，不触碰宿主的编辑缓存。
                    if (!globalThis.__TAURITAVERN__ && !globalThis.__TAURITAVERN_MAIN_READY__) {
                        const expected = structuredClone(data);
                        const response = await fetch('/api/worldinfo/get', {
                            method: 'POST', headers: script.getRequestHeaders(), body: JSON.stringify({ name }),
                            signal: controller.signal,
                        });
                        if (!response.ok || !sameEntryValue(await response.json(), expected)) return;
                    }
                    if (!controller.signal.aborted && worldNames().includes(name)) callback(name, time);
                } catch (error) {
                    if (!controller.signal.aborted) console.warn('[WBV] 未能确认原版编辑已保存', error);
                }
            };
            if (type) source?.on?.(type, onUpdate);
            return () => {
                onStoredEdit = null;
                controller.abort();
                if (type) source?.removeListener?.(type, onUpdate);
            };
        },

        onBookUpdated(callback) {
            const type = script.event_types.WORLDINFO_UPDATED;
            if (!type || !script.eventSource?.on) return;
            script.eventSource.on(type, callback);
            cleanup.push(() => script.eventSource.removeListener?.(type, callback));
        },

        onCharacterDeleted(callback) {
            const type = script.event_types?.CHARACTER_DELETED;
            const source = script.eventSource;
            if (!type || typeof source?.on !== 'function') return null;
            source.on(type, callback);
            const unsubscribe = () => source.removeListener?.(type, callback);
            cleanup.push(unsubscribe);
            return unsubscribe;
        },

        onThemeChanged(callback) {
            const type = script.event_types?.THEME_CHANGED;
            const source = script.eventSource;
            const onTheme = debounce(() => callback?.(), 120);
            if (type && typeof source?.on === 'function') {
                source.on(type, onTheme);
                cleanup.push(() => source.removeListener?.(type, onTheme));
                return;
            }
            // 没有主题事件的宿主，仍可从根节点的主题样式更新中同步美化色板。
            themePalette();
            let previousKey = paletteCache.key;
            const observer = new MutationObserver(debounce(() => {
                themePalette();
                if (paletteCache.key === previousKey) return;
                previousKey = paletteCache.key;
                callback?.();
            }, 120));
            for (const node of [document.documentElement, document.body]) {
                if (node) observer.observe(node, { attributes: true, attributeFilter: ['class', 'style'] });
            }
            cleanup.push(() => observer.disconnect());
        },

        onDrawerOpen(callback) {
            const drawer = document.getElementById('WorldInfo');
            if (drawer && !drawerObserver) {
                let wasOpen = drawer.classList.contains('openDrawer');
                drawerObserver = new MutationObserver(() => {
                    const open = drawer.classList.contains('openDrawer');
                    if (open && !wasOpen) callback();
                    wasOpen = open;
                });
                drawerObserver.observe(drawer, { attributes: true, attributeFilter: ['class'] });
            }
        },
    };

    return adapter;
}
