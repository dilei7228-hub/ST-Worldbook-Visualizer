/* Worldbook Visual - 跟随 SillyTavern 主题的玻璃书架 */

/* ------------------------------------------------------------------ */
/* 主题变量层                                                          */
/* 所有颜色都从当前主题的 CSS 变量推导，不写死任何色值。               */
/*   --SmartThemeBodyColor    正文色  -> 文字、细线、书脊文字           */
/*   --SmartThemeBlurTintColor 面板底色 -> 玻璃面、遮罩                 */
/*   --SmartThemeQuoteColor   强调色  -> 选中态、开关、书脊配色基准      */
/*   --SmartThemeShadowColor  阴影色                                    */
/* ------------------------------------------------------------------ */

#wbv-root,
#wbv-portal {
    /* 文字 */
    --wbv-ink: var(--SmartThemeBodyColor, #e8e8e8);
    --wbv-ink-2: color-mix(in srgb, var(--wbv-ink) 78%, transparent);
    --wbv-ink-3: color-mix(in srgb, var(--wbv-ink) 56%, transparent);
    --wbv-ink-4: color-mix(in srgb, var(--wbv-ink) 38%, transparent);

    /* 玻璃面：主题底色分 6 层，深色主题自动变深、浅色主题自动变浅 */
    --wbv-tint: var(--SmartThemeBlurTintColor, rgba(30, 30, 30, 0.86));
    --wbv-s1: color-mix(in srgb, var(--wbv-tint) 18%, transparent);
    --wbv-s2: color-mix(in srgb, var(--wbv-tint) 30%, transparent);
    --wbv-s3: color-mix(in srgb, var(--wbv-tint) 44%, transparent);
    --wbv-s4: color-mix(in srgb, var(--wbv-tint) 58%, transparent);
    --wbv-s5: color-mix(in srgb, var(--wbv-tint) 74%, transparent);
    --wbv-s6: color-mix(in srgb, var(--wbv-tint) 90%, transparent);

    /* 细线与高光：文字色低透明度，深/浅主题都成立 */
    --wbv-h1: color-mix(in srgb, var(--wbv-ink) 8%, transparent);
    --wbv-h2: color-mix(in srgb, var(--wbv-ink) 15%, transparent);
    --wbv-h3: color-mix(in srgb, var(--wbv-ink) 24%, transparent);

    /* 强调色 */
    --wbv-accent: var(--SmartThemeQuoteColor, var(--wbv-ink));
    --wbv-a1: color-mix(in srgb, var(--wbv-accent) 16%, transparent);
    --wbv-a2: color-mix(in srgb, var(--wbv-accent) 32%, transparent);
    --wbv-a3: color-mix(in srgb, var(--wbv-accent) 55%, transparent);
    --wbv-a4: color-mix(in srgb, var(--wbv-accent) 82%, transparent);

    /* 阴影 */
    --wbv-shadow: var(--SmartThemeShadowColor, rgba(0, 0, 0, 0.55));
    --wbv-sh1: color-mix(in srgb, var(--wbv-shadow) 30%, transparent);
    --wbv-sh2: color-mix(in srgb, var(--wbv-shadow) 55%, transparent);
    --wbv-sh3: color-mix(in srgb, var(--wbv-shadow) 80%, transparent);

    /* 书脊打光：白光只做高光，不承担配色 */
    --wbv-gl1: rgba(255, 255, 255, 0.1);
    --wbv-gl2: rgba(255, 255, 255, 0.2);
    --wbv-gl3: rgba(255, 255, 255, 0.32);
    --wbv-gl4: rgba(255, 255, 255, 0.5);

    --wbv-radius: 18px;
}

/* 老浏览器（不支持 color-mix）降级：全部走中性灰玻璃，不出现固定配色 */
@supports not (color: color-mix(in srgb, #000 50%, #fff)) {
    #wbv-root,
    #wbv-portal {
        --wbv-ink-2: rgba(210, 210, 210, 0.78);
        --wbv-ink-3: rgba(210, 210, 210, 0.56);
        --wbv-ink-4: rgba(210, 210, 210, 0.38);
        --wbv-s1: rgba(128, 128, 128, 0.1);
        --wbv-s2: rgba(128, 128, 128, 0.18);
        --wbv-s3: rgba(128, 128, 128, 0.26);
        --wbv-s4: rgba(128, 128, 128, 0.36);
        --wbv-s5: rgba(128, 128, 128, 0.48);
        --wbv-s6: rgba(40, 40, 40, 0.72);
        --wbv-h1: rgba(200, 200, 200, 0.1);
        --wbv-h2: rgba(200, 200, 200, 0.18);
        --wbv-h3: rgba(200, 200, 200, 0.26);
        --wbv-a1: rgba(150, 180, 200, 0.16);
        --wbv-a2: rgba(150, 180, 200, 0.32);
        --wbv-a3: rgba(150, 180, 200, 0.55);
        --wbv-a4: rgba(150, 180, 200, 0.82);
        --wbv-sh1: rgba(0, 0, 0, 0.16);
        --wbv-sh2: rgba(0, 0, 0, 0.3);
        --wbv-sh3: rgba(0, 0, 0, 0.45);
    }
}

#wbv-root {
    position: relative;
    box-sizing: border-box;
    width: 100%;
    max-width: 100%;
    margin: 6px 0 14px;
    padding: 12px 10px 16px;
    border-radius: 22px;
    color: var(--wbv-ink);
    font-size: 14px;
    line-height: 1.45;
    background: linear-gradient(158deg, var(--wbv-s3), var(--wbv-s2));
    border: 1px solid var(--wbv-h2);
    box-shadow:
        inset 0 1px 0 var(--wbv-h1),
        0 18px 42px -30px var(--wbv-shadow);
    backdrop-filter: blur(14px) saturate(1.14);
    -webkit-backdrop-filter: blur(14px) saturate(1.14);
    overflow: hidden;
    isolation: isolate;
}

#wbv-root,
#wbv-root * {
    box-sizing: border-box;
}

#wbv-root button,
#wbv-root input,
#wbv-root select {
    font-family: inherit;
    color: inherit;
}

#wbv-root button {
    appearance: none;
    -webkit-appearance: none;
    border: 0;
    background: transparent;
    cursor: pointer;
    font-size: inherit;
    line-height: 1.1;
    padding: 0;
}

#wbv-root button:focus-visible,
#wbv-root input:focus-visible {
    outline: 2px solid var(--wbv-a3);
    outline-offset: 2px;
}

#wbv-root .wbv-hidden {
    display: none !important;
}

/* ---------- 顶部选书 ---------- */

#wbv-root .wbv-nav {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
}

#wbv-root .wbv-round {
    flex: 0 0 auto;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--wbv-ink-3);
    font-size: 22px;
    font-weight: 300;
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
    box-shadow:
        inset 0 1px 0 var(--wbv-h1),
        0 6px 16px -12px var(--wbv-sh1);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    transition: transform 0.18s ease, background 0.18s ease, color 0.18s ease;
}

#wbv-root .wbv-round:hover {
    background: var(--wbv-s4);
    color: var(--wbv-ink-2);
    transform: translateY(-1px);
}

#wbv-root .wbv-round:active {
    transform: scale(0.94);
}

#wbv-root .wbv-title-block {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
    align-items: flex-start;
}

#wbv-root .wbv-bookname {
    max-width: 100%;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: 0.03em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

#wbv-root .wbv-status-row {
    display: flex;
    flex-wrap: nowrap;
    gap: 4px;
    max-width: 100%;
}

#wbv-root .wbv-status {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 22px;
    padding: 0 6px;
    border-radius: 999px;
    font-size: 11px;
    line-height: 1;
    white-space: nowrap;
    color: var(--wbv-ink-2);
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
    transition: background 0.18s ease;
}

#wbv-root .wbv-status:not(.wbv-status-readonly):not(:disabled):hover {
    background: var(--wbv-s4);
}

#wbv-root .wbv-status-readonly {
    cursor: default;
}

#wbv-root .wbv-status .wbv-dot {
    width: 6px;
    height: 6px;
}

#wbv-root .wbv-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--wbv-ink-4);
    box-shadow: 0 0 0 3px var(--wbv-h1);
    flex: 0 0 auto;
}

#wbv-root .wbv-status.on .wbv-dot,
#wbv-root .wbv-dot.on {
    background: var(--wbv-accent);
    box-shadow: 0 0 0 3px var(--wbv-a1);
}

#wbv-root .wbv-status.off .wbv-dot,
#wbv-root .wbv-dot.off {
    background: var(--wbv-ink-4);
    box-shadow: 0 0 0 3px var(--wbv-h1);
}

/* ---------- 搜索 ---------- */

#wbv-root .wbv-search {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 11px 0 8px;
    padding: 8px 11px;
    border-radius: 14px;
    background: var(--wbv-s3);
    border: 1px solid var(--wbv-h2);
    box-shadow:
        inset 0 1px 0 var(--wbv-h2),
        0 8px 20px -18px var(--wbv-sh1);
}

#wbv-root .wbv-search-icon {
    flex: 0 0 auto;
    width: 15px;
    height: 15px;
    color: var(--wbv-ink-3);
}

#wbv-root .wbv-search input {
    flex: 1 1 auto;
    min-width: 0;
    height: 20px;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    font-size: 13px;
    letter-spacing: 0.02em;
}

#wbv-root .wbv-search input::placeholder {
    color: var(--wbv-ink-4);
}

#wbv-root .wbv-search-clear {
    flex: 0 0 auto;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--wbv-ink-3);
    font-size: 14px;
    background: var(--wbv-s3);
}

#wbv-root .wbv-search-clear:hover {
    color: var(--wbv-ink-2);
}

/* ---------- 工具栏 ---------- */

#wbv-root .wbv-toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 8px;
}

#wbv-root .wbv-chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 27px;
    padding: 0 10px;
    border-radius: 10px;
    font-size: 11.5px;
    letter-spacing: 0.03em;
    color: var(--wbv-ink-2);
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
    box-shadow: inset 0 1px 0 var(--wbv-h1);
    transition: background 0.16s ease, transform 0.16s ease, color 0.16s ease;
}

#wbv-root .wbv-chip:hover {
    background: var(--wbv-s4);
    color: var(--wbv-ink);
    transform: translateY(-1px);
}

#wbv-root .wbv-chip.active {
    background: linear-gradient(160deg, var(--wbv-a1), var(--wbv-a2));
    border-color: var(--wbv-a3);
    color: var(--wbv-ink);
    font-weight: 600;
    box-shadow:
        inset 0 1px 0 var(--wbv-h1),
        0 6px 16px -12px var(--wbv-a2);
}

/* ---------- 分组长条 ---------- */

#wbv-root .wbv-group-strip {
    display: none;
    gap: 6px;
    margin: 0 0 9px;
    padding: 2px 1px 4px;
    overflow-x: auto;
    scrollbar-width: none;
}

#wbv-root .wbv-group-strip.show {
    display: flex;
}

#wbv-root .wbv-group-strip::-webkit-scrollbar {
    display: none;
}

#wbv-root .wbv-group-chip {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 25px;
    padding: 0 11px;
    border-radius: 999px;
    font-size: 11px;
    color: var(--wbv-ink-2);
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
    white-space: nowrap;
}

#wbv-root .wbv-group-chip.active {
    color: var(--wbv-ink);
    background: var(--wbv-a2);
    border-color: var(--wbv-a3);
    font-weight: 600;
}

#wbv-root .wbv-group-chip small {
    font-size: 10px;
    opacity: 0.62;
}

/* ---------- 书架 ---------- */

#wbv-root .wbv-shelf-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 3px 1px 7px;
}

#wbv-root .wbv-shelf-label {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 11px;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--wbv-ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

#wbv-root .wbv-pager {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

#wbv-root .wbv-pager button {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--wbv-ink-3);
    font-size: 15px;
    background: var(--wbv-s1);
    border: 1px solid var(--wbv-h2);
}

#wbv-root .wbv-pager button:disabled {
    opacity: 0.35;
    cursor: default;
}

#wbv-root .wbv-shelf-board {
    position: relative;
    margin: 0 -2px;
    padding: 12px 5px 0;
    border-radius: 16px;
    background:
        radial-gradient(100% 120% at 50% 0%, var(--wbv-h1), transparent 64%),
        linear-gradient(180deg, var(--wbv-s2), var(--wbv-s1));
    border: 1px solid var(--wbv-h2);
    box-shadow: inset 0 1px 0 var(--wbv-h1);
    overflow: hidden;
}

#wbv-root .wbv-shelf-board::before {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0.5;
    background-image: repeating-linear-gradient(90deg, var(--wbv-h1) 0 1px, transparent 1px 9px);
    mask-image: linear-gradient(180deg, transparent, #000 70%);
    -webkit-mask-image: linear-gradient(180deg, transparent, #000 70%);
}

#wbv-root .wbv-shelf-row {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 5px;
    min-height: 162px;
    padding: 9px 3px 0;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
}

#wbv-root .wbv-shelf-row::-webkit-scrollbar {
    display: none;
}

#wbv-root .wbv-shelf-plank {
    position: relative;
    height: 24px;
    margin: 0 1px -1px;
    border-radius: 3px 3px 12px 12px;
    /* 一块压出来的玻璃板：顶面亮、板体透、底边收暗 */
    background:
        /* 顶面镜面反光：深色主题最明显 */
        linear-gradient(180deg, var(--wbv-gl4) 0, var(--wbv-gl2) 6%, transparent 17%),
        /* 板体用文字色的极低透明度：深色主题泛白、浅色主题泛灰，两边都浮得起来 */
        linear-gradient(180deg, var(--wbv-h1) 0, var(--wbv-h1) 58%, var(--wbv-h2) 100%),
        var(--wbv-s1);
    border: 1px solid var(--wbv-h2);
    border-top-color: var(--wbv-h3);
    box-shadow:
        inset 0 1px 0 var(--wbv-gl3),
        inset 0 -1px 0 var(--wbv-h3),
        inset 0 -12px 14px -14px var(--wbv-sh3),
        0 10px 18px -13px var(--wbv-sh2);
    backdrop-filter: blur(12px) saturate(1.25);
    -webkit-backdrop-filter: blur(12px) saturate(1.25);
    overflow: hidden;
}

/* 玻璃棱：顶面被灯扫亮的那一道，带一点柔光 */
#wbv-root .wbv-shelf-plank::before {
    content: '';
    position: absolute;
    left: 2%;
    right: 2%;
    top: 0;
    height: 7px;
    pointer-events: none;
    background: linear-gradient(180deg, var(--wbv-gl3), transparent);
    filter: blur(0.5px);
}

/* 板体内部的斜向反光 + 前立面暗边，撑出厚度 */
#wbv-root .wbv-shelf-plank::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    background:
        /* 前立面：底部压暗一条，像玻璃的切口 */
        linear-gradient(180deg, transparent 62%, var(--wbv-sh1) 100%),
        /* 两道斜向反光，像光从侧面穿过玻璃 */
        linear-gradient(104deg, transparent 4%, var(--wbv-gl2) 20%, transparent 34%, transparent 56%, var(--wbv-gl1) 70%, transparent 86%);
    opacity: 0.9;
}

#wbv-root .wbv-spine {
    position: relative;
    flex: 0 0 auto;
    width: var(--w, 29px);
    height: var(--h, 132px);
    border-radius: 5px 8px 8px 5px;
    transform-origin: bottom center;
    background:
        linear-gradient(90deg, var(--wbv-gl3), transparent 16%, var(--wbv-sh1) 78%, var(--wbv-sh2)),
        linear-gradient(180deg, var(--wbv-c, var(--wbv-accent)), var(--wbv-c2, var(--wbv-a4)));
    border: 1px solid var(--wbv-gl1);
    box-shadow:
        0 16px 20px -15px var(--wbv-sh2),
        inset -4px 0 7px var(--wbv-sh1),
        inset 4px 0 8px var(--wbv-gl2);
    transition: transform 0.24s cubic-bezier(0.2, 0.8, 0.3, 1), box-shadow 0.24s ease, filter 0.24s ease;
    cursor: pointer;
}

#wbv-root .wbv-spine::before {
    content: '';
    position: absolute;
    left: 2px;
    right: 2px;
    top: 7px;
    height: 1px;
    border-radius: 2px;
    background: var(--wbv-gl3);
    box-shadow: 0 3px 0 var(--wbv-gl1);
}

#wbv-root .wbv-spine::after {
    content: '';
    position: absolute;
    left: 3px;
    right: 3px;
    bottom: 9px;
    height: 5px;
    border-radius: 3px;
    background: var(--wbv-gl2);
    box-shadow: 0 2px 0 var(--wbv-sh1);
}

#wbv-root .wbv-spine:hover {
    transform: translateY(-7px) rotate(-1.2deg);
    box-shadow:
        0 22px 25px -16px var(--wbv-sh2),
        inset -4px 0 7px var(--wbv-sh1),
        inset 4px 0 8px var(--wbv-gl2);
}

#wbv-root .wbv-spine.is-active {
    transform: translateY(-13px);
    filter: saturate(1.03);
    box-shadow:
        0 26px 30px -18px var(--wbv-sh3),
        0 0 0 1px var(--wbv-a3),
        0 0 22px -4px var(--wbv-a2),
        inset -4px 0 7px var(--wbv-sh1),
        inset 4px 0 8px var(--wbv-gl2);
}

#wbv-root .wbv-spine-title {
    position: absolute;
    top: 22px;
    left: 50%;
    transform: translateX(-50%);
    max-height: calc(var(--h, 132px) - 48px);
    max-width: calc(var(--w, 29px) - 4px);
    writing-mode: vertical-rl;
    text-orientation: mixed;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.12em;
    line-height: 1.25;
    color: var(--wbv-spine-ink, var(--wbv-ink));
    opacity: 0.82;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
}

#wbv-root .wbv-side-dot {
    box-sizing: border-box;
    width: 8px;
    height: 8px;
    border: 1px solid rgba(15, 23, 21, 0.8);
    border-radius: 50%;
    pointer-events: none;
}

#wbv-root .wbv-spine-dot {
    position: absolute;
    transform: translateX(-50%);
    top: 11px;
    left: 50%;
    z-index: 3;
}

#wbv-root .wbv-side-dot.on {
    background: #8dffcb;
    box-shadow: 0 0 0 1px rgba(204, 255, 234, 0.7), 0 0 7px #42e4a2;
}

#wbv-root .wbv-side-dot.off {
    background: #555c59;
    box-shadow: 0 0 0 1px rgba(235, 240, 237, 0.25);
}

/* ---------- 网格书模 ---------- */

#wbv-root .wbv-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 160px));
    justify-content: center;
    gap: 18px;
    padding: 14px 10px 12px;
    border-radius: 16px;
    background:
        radial-gradient(100% 120% at 50% 0%, var(--wbv-s2), transparent 66%),
        linear-gradient(180deg, var(--wbv-s2), var(--wbv-s1));
    border: 1px solid var(--wbv-h2);
}

#wbv-root .wbv-bookcard {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    min-width: 0;
    padding: 3px 1px 5px;
    border-radius: 13px;
}

#wbv-root .wbv-bookcard:focus-visible {
    outline: 2px solid var(--wbv-a4);
    outline-offset: 2px;
}

#wbv-root .wbv-face {
    width: 100%;
    --wbv-book-radius: 4px 8px 8px 4px;
    box-shadow:
        0 16px 24px -16px var(--wbv-sh2),
        0 2px 3px var(--wbv-sh1);
    transform-origin: left center;
}

.wbv-book-front {
    position: relative;
    display: block;
    min-width: 0;
    aspect-ratio: var(--wbv-book-ratio);
    border-radius: var(--wbv-book-radius, 4px 8px 8px 4px);
    isolation: isolate;
}

.wbv-book-cover {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    background-color: var(--wbv-c, var(--wbv-accent));
    background-image: var(--wbv-cover, none);
    /* 旧封面换比例时只改变留边，不拉伸、重新裁切或写回原图。 */
    background-size: contain;
    background-position: center;
    background-repeat: no-repeat;
}

.wbv-book-front[data-book-model='paperback'] .wbv-book-cover {
    inset: 0.75% 1.5% 0.75% 0;
    border-radius: 2px 3px 3px 2px;
    box-shadow: inset 0 0 0 1px rgba(31, 26, 23, 0.22);
}

.wbv-book-front[data-book-model='paperback'] {
    background: linear-gradient(90deg, #c8b9a0, #f8f3e5);
    border-radius: 2px 4px 4px 2px;
}

.wbv-book-front[data-book-model='paperback'] .wbv-book-cover::after,
.wbv-book-front[data-book-model='hardcover'] .wbv-book-cover::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, rgba(24, 20, 18, 0.3), transparent 7%);
    pointer-events: none;
}

.wbv-book-front[data-book-model='hardcover']::before {
    content: '';
    position: absolute;
    inset: 3.75% 0 0.75% 5%;
    border-radius: inherit;
    background: color-mix(in srgb, var(--wbv-c, var(--wbv-accent)) 61%, #201c20);
    z-index: -2;
}

.wbv-book-front[data-book-model='hardcover'] .wbv-book-cover {
    inset: 0 11% 11% 0;
    box-shadow: 1px 1px 2px rgba(25, 19, 15, 0.44), inset 0 0 0 1px rgba(25, 19, 15, 0.3);
}

.wbv-book-front[data-book-model='hardcover']::after {
    content: '';
    position: absolute;
    inset: 8% 1.5% 3.5% 8%;
    border-radius: 0 2px 2px 0;
    background: repeating-linear-gradient(90deg, #f1e8d2 0 1px, #cbbb9e 1px 2px);
    z-index: -1;
}

.wbv-book-front[data-book-model='cloth'] .wbv-book-cover::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 12%;
    background:
        repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.13) 0 1px, transparent 1px 2px),
        repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.18) 0 1px, transparent 1px 3px),
        color-mix(in srgb, var(--wbv-c, var(--wbv-accent)) 65%, #29211e);
}

.wbv-book-front[data-book-model='cloth'] .wbv-book-cover::after {
    content: '';
    position: absolute;
    inset: 4% 5% 4% 17%;
    border: 1px solid rgba(218, 178, 99, 0.85);
    border-radius: 1px;
}

.wbv-book-front[data-book-model='stitched'] .wbv-book-cover {
    border-radius: 1px 3px 3px 1px;
    box-shadow: inset 0 0 0 1px rgba(85, 58, 37, 0.37), 1px 1px #aa9576;
}

#wbv-root .wbv-bookcard.is-open .wbv-face {
    transform: perspective(1400px) rotateY(-7deg) rotateX(1.5deg);
    box-shadow:
        0 22px 30px -18px var(--wbv-sh2),
        0 3px 4px var(--wbv-sh1);
}

#wbv-root .wbv-bookcard.is-active .wbv-face {
    outline: 2px solid var(--wbv-a4);
    outline-offset: 1px;
}

#wbv-root .wbv-face[data-book-model='classic'] .wbv-book-cover::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: linear-gradient(105deg, var(--wbv-s2), transparent 32%, transparent 72%, var(--wbv-sh1));
}

.wbv-book-model,
.wbv-book-decoration {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}

.wbv-book-model {
    mix-blend-mode: multiply;
}

#wbv-root .wbv-book-caption {
    display: grid;
    justify-items: center;
    gap: 4px;
    width: 100%;
}

#wbv-root .wbv-book-label {
    width: 100%;
    text-align: center;
    font-size: 11px;
    font-weight: 600;
    color: var(--wbv-ink);
    line-height: 1.25;
    word-break: break-all;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

/* ---------- 选中详情 ---------- */

#wbv-root .wbv-detail {
    display: flex;
    gap: 11px;
    align-items: center;
    margin-top: 10px;
    padding: 10px;
    border-radius: 16px;
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
    box-shadow: inset 0 1px 0 var(--wbv-h1);
}

#wbv-root .wbv-mini {
    flex: 0 0 auto;
    width: 54px;
    --wbv-book-radius: 3px 6px 6px 3px;
    box-shadow: 0 10px 16px -11px var(--wbv-sh2);
    transform: perspective(420px) rotateY(-8deg);
}

#wbv-root .wbv-detail-body {
    flex: 1 1 auto;
    min-width: 0;
}

#wbv-root .wbv-detail-name {
    font-size: 13.5px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

#wbv-root .wbv-detail-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    margin-top: 3px;
    font-size: 10.5px;
    color: var(--wbv-ink-3);
}

#wbv-root .wbv-binding-modes {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

#wbv-root .wbv-binding-details {
    display: grid;
    gap: 2px;
    margin-top: 4px;
    color: var(--wbv-ink-3);
    font-size: 10.5px;
    line-height: 1.45;
    overflow-wrap: anywhere;
}

#wbv-root .wbv-detail-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 5px;
}

#wbv-root .wbv-tag {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 19px;
    padding: 0 7px;
    border-radius: 999px;
    font-size: 10px;
    color: var(--wbv-ink-2);
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
}

#wbv-root .wbv-detail-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
}

#wbv-root .wbv-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 28px;
    padding: 0 11px;
    border-radius: 9px;
    font-size: 11.5px;
    color: var(--wbv-ink-2);
    background: var(--wbv-s3);
    border: 1px solid var(--wbv-h2);
    box-shadow: inset 0 1px 0 var(--wbv-h1);
    transition: transform 0.16s ease, background 0.16s ease;
}

#wbv-root .wbv-btn:hover {
    transform: translateY(-1px);
    background: var(--wbv-s5);
}

/* 「跟随主题」当前已生效时的样子：不再可点，但看得出是选中态 */
#wbv-root .wbv-btn.is-on {
    color: var(--wbv-ink);
    background: var(--wbv-a2);
    border-color: var(--wbv-a3);
    font-weight: 600;
}

#wbv-root .wbv-btn[disabled] {
    cursor: default;
    transform: none;
}

#wbv-root .wbv-btn.primary {
    color: var(--wbv-ink);
    font-weight: 600;
    background: linear-gradient(160deg, var(--wbv-a1), var(--wbv-a2));
    border-color: var(--wbv-a3);
    box-shadow:
        inset 0 1px 0 var(--wbv-h1),
        0 8px 16px -14px var(--wbv-a2);
}

#wbv-root .wbv-empty {
    padding: 28px 14px;
    text-align: center;
    font-size: 12px;
    color: var(--wbv-ink-3);
    letter-spacing: 0.03em;
}

/* ---------- 阅读视图 ---------- */

#wbv-root .wbv-reader {
    display: none;
}

#WorldInfo.wbv-reading #wbv-root .wbv-hero,
#preview-drawer.wbv-reading #wbv-root .wbv-hero {
    display: none;
}

#WorldInfo.wbv-reading #wbv-root .wbv-reader,
#preview-drawer.wbv-reading #wbv-root .wbv-reader {
    display: block;
}

#wbv-root .wbv-reader-head {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-bottom: 9px;
}

#wbv-root .wbv-reader-back {
    flex: 0 0 auto;
    height: 27px;
    padding: 0 10px 0 7px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 11px;
    color: var(--wbv-ink-2);
    background: var(--wbv-s3);
    border: 1px solid var(--wbv-h2);
}

#wbv-root .wbv-reader-book {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
}

#wbv-root .wbv-reader-mini {
    display: grid;
    place-items: center;
    width: 26px;
    height: calc(26px * 7 / 5);
    flex: 0 0 auto;
}

#wbv-root .wbv-reader-mini .wbv-book-front {
    /* 书模缩放在原有槽位内，标题、返回和刷新按钮不挪位。 */
    width: min(100%, calc(26px * 7 / 5 * var(--wbv-book-shape)));
    --wbv-book-radius: 2px 4px 4px 2px;
    box-shadow: 0 5px 8px -6px var(--wbv-sh2);
}

#wbv-root .wbv-reader-name {
    min-width: 0;
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

#wbv-root .wbv-reader-name small {
    display: block;
    font-size: 9.5px;
    font-weight: 400;
    color: var(--wbv-ink-3);
    letter-spacing: 0.03em;
}

#wbv-root .wbv-reader-refresh {
    flex: 0 0 auto;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--wbv-ink-3);
    font-size: 15px;
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
}

#wbv-root .wbv-openbook {
    position: relative;
    padding: 12px 11px 13px;
    border-radius: 18px 18px 20px 20px;
    background:
        radial-gradient(120% 110% at 50% 0%, var(--wbv-h1), transparent 60%),
        linear-gradient(180deg, var(--wbv-s4), var(--wbv-s2));
    border: 1px solid var(--wbv-h2);
    box-shadow:
        inset 0 1px 0 var(--wbv-h1),
        inset 0 -12px 24px -20px var(--wbv-sh1),
        0 20px 40px -34px var(--wbv-sh2);
}

#wbv-root .wbv-toc-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 7px;
}

#wbv-root .wbv-toc-title {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--wbv-ink);
}

#wbv-root .wbv-toc-count {
    font-size: 10px;
    letter-spacing: 0.04em;
    color: var(--wbv-ink-3);
}

#wbv-root .wbv-toc-search {
    width: 100%;
    height: 30px;
    padding: 0 11px;
    border-radius: 10px;
    border: 1px solid var(--wbv-h2);
    background: var(--wbv-s2);
    outline: 0;
    font-size: 11.5px;
    box-shadow: inset 0 1px 0 var(--wbv-h2);
}

#wbv-root .wbv-toc-search::placeholder {
    color: var(--wbv-ink-4);
}

#wbv-root .wbv-toc-groups {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 7px 0 2px;
}

#wbv-root .wbv-toc-group {
    height: 22px;
    padding: 0 9px;
    border-radius: 999px;
    font-size: 10px;
    color: var(--wbv-ink-2);
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
}

#wbv-root .wbv-toc-group.active {
    color: var(--wbv-ink);
    background: var(--wbv-a2);
    border-color: var(--wbv-a3);
    font-weight: 600;
}

#wbv-root .wbv-toc-section {
    margin-top: 8px;
}

#wbv-root .wbv-toc-section > summary {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 1px;
    list-style: none;
    cursor: pointer;
    font-size: 10.5px;
    letter-spacing: 0.06em;
    color: var(--wbv-ink-3);
    user-select: none;
}

#wbv-root .wbv-toc-section > summary::-webkit-details-marker {
    display: none;
}

#wbv-root .wbv-toc-section > summary::before {
    content: '';
    width: 5px;
    height: 5px;
    border-right: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
    transform: rotate(-45deg);
    transition: transform 0.18s ease;
    margin-right: 2px;
}

#wbv-root .wbv-toc-section[open] > summary::before {
    transform: rotate(45deg) translateY(-1px);
}

#wbv-root .wbv-toc-section > summary b {
    font-weight: 600;
    color: var(--wbv-ink-2);
}

#wbv-root .wbv-toc-section .wbv-toc-hint {
    margin-left: auto;
    font-size: 9px;
    color: var(--wbv-ink-4);
    letter-spacing: 0;
}

#wbv-root .wbv-toc-row {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-height: 38px;
    padding: 5px 7px;
    margin-bottom: 4px;
    border-radius: 10px;
    text-align: left;
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
    transition: background 0.16s ease, transform 0.16s ease;
}

#wbv-root .wbv-toc-row:hover {
    background: var(--wbv-s4);
    transform: translateX(1px);
}

#wbv-root .wbv-toc-row.is-off {
    opacity: 0.66;
}

#wbv-root .wbv-toc-main {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    text-align: left;
    background: transparent;
    border: 0;
    padding: 0;
}

#wbv-root .wbv-toc-dot {
    flex: 0 0 auto;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--wbv-accent);
    box-shadow: 0 0 0 3px var(--wbv-a1);
}

#wbv-root .wbv-toc-row.is-off .wbv-toc-dot {
    background: var(--wbv-ink-4);
    box-shadow: 0 0 0 3px var(--wbv-h1);
}

#wbv-root .wbv-toc-text {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
}

#wbv-root .wbv-toc-name {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--wbv-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

#wbv-root .wbv-toc-keys {
    font-size: 9.5px;
    color: var(--wbv-ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

#wbv-root .wbv-toc-badge {
    flex: 0 0 auto;
    height: 18px;
    padding: 0 6px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    font-size: 9px;
    color: var(--wbv-ink-3);
    background: var(--wbv-s3);
    border: 1px solid var(--wbv-h2);
    white-space: nowrap;
}

#wbv-root .wbv-toc-badge.constant {
    color: var(--wbv-ink);
    background: var(--wbv-a2);
    border-color: var(--wbv-a3);
}

#wbv-root .wbv-toc-tag {
    flex: 0 0 auto;
    max-width: 64px;
    height: 20px;
    padding: 0 6px;
    border-radius: 6px;
    font-size: 9px;
    color: var(--wbv-ink-3);
    background: var(--wbv-s1);
    border: 1px solid var(--wbv-h2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

#wbv-root .wbv-toc-tag.has-tag {
    color: var(--wbv-ink-2);
    background: var(--wbv-s2);
    border-color: var(--wbv-h2);
}

#wbv-root .wbv-toc-switch {
    flex: 0 0 auto;
    width: 30px;
    height: 18px;
    border-radius: 999px;
    position: relative;
    background: var(--wbv-h3);
    transition: background 0.18s ease;
}

#wbv-root .wbv-toc-switch::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--wbv-ink);
    box-shadow: 0 1px 3px var(--wbv-sh1);
    transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.3, 1);
}

#wbv-root .wbv-toc-row:not(.is-off) .wbv-toc-switch {
    background: var(--wbv-a4);
}

#wbv-root .wbv-toc-row:not(.is-off) .wbv-toc-switch::after {
    transform: translateX(12px);
}

#wbv-root .wbv-reader-empty {
    padding: 18px 10px;
    text-align: center;
    font-size: 11px;
    color: var(--wbv-ink-3);
}

#wbv-root .wbv-page-hint {
    margin: 9px 0 0;
    font-size: 10px;
    color: var(--wbv-ink-3);
}

#wbv-root .wbv-page-jump {
    display: block;
    width: 100%;
    min-height: 36px;
    margin-top: 7px;
    padding: 7px 9px;
    border: 1px dashed var(--wbv-a3);
    border-radius: 11px;
    color: var(--wbv-ink);
    background: var(--wbv-s1);
    font-size: 12px;
}

#wbv-root .wbv-page-jump:hover:not(:disabled) {
    background: var(--wbv-a1);
}

#wbv-root .wbv-page-jump:disabled {
    opacity: 0.55;
    cursor: wait;
}

.wbv-group-modal .wbv-group-pane {
    margin: 12px 0;
    padding: 10px;
    border: 1px solid var(--wbv-h2);
    border-radius: 12px;
}

.wbv-group-modal .wbv-group-pane h4 {
    margin: 0 0 6px;
    font-size: 13px;
}

.wbv-group-modal .wbv-group-form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px;
    margin-bottom: 7px;
}

.wbv-group-modal .wbv-group-form input[type='text'] {
    margin: 0;
}

.wbv-group-modal .wbv-choice-strip {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 4px 8px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
}

.wbv-group-modal .wbv-choice-strip p {
    margin: 0;
}

.wbv-group-modal .wbv-choice-chip,
.wbv-group-modal .wbv-group-admin-chip {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    min-height: 34px;
    max-width: 100%;
    padding: 4px 10px;
    border: 1px solid var(--wbv-h2);
    border-radius: 999px;
    color: var(--wbv-ink-2);
    background: var(--wbv-s3);
    font-size: 12px;
    line-height: 1.25;
    overflow-wrap: anywhere;
}

.wbv-group-modal .wbv-choice-chip[aria-pressed='true'] {
    border-color: var(--wbv-ink);
    color: var(--wbv-tint);
    background: var(--wbv-ink);
    font-weight: 600;
}

.wbv-group-modal .wbv-group-admin-chip {
    gap: 4px;
    padding-right: 3px;
}

.wbv-group-modal .wbv-group-admin-chip button {
    flex: 0 0 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    color: var(--wbv-ink);
    background: var(--wbv-s1);
    font-size: 16px;
}

.wbv-group-modal .wbv-group-confirm:not([hidden]) {
    margin-top: 6px;
    padding: 8px;
    border: 1px dashed var(--wbv-h2);
    border-radius: 8px;
    overflow-wrap: anywhere;
}

.wbv-group-modal .wbv-group-error {
    color: var(--wbv-ink);
    font-weight: 600;
}

/* ---------- 阅读模式：彻底隐藏原版条目表单 ---------- */

#WorldInfo.wbv-reading #wiTopBlock,
#preview-drawer.wbv-reading #wiTopBlock {
    display: none !important;
}

#WorldInfo.wbv-active #world_popup,
#preview-drawer.wbv-active #world_popup {
    display: none !important;
}

/* ---------- 原版模式：彻底恢复原版，只留一个回书架的胶囊 ---------- */

#WorldInfo.wbv-original #wbv-root,
#preview-drawer.wbv-original #wbv-root {
    display: none !important;
}

#WorldInfo.wbv-original #world_popup,
#preview-drawer.wbv-original #world_popup {
    display: block !important;
}

.wbv-back-shelf {
    display: none;
}

#WorldInfo.wbv-original > .wbv-back-shelf,
#preview-drawer.wbv-original > .wbv-back-shelf {
    display: inline-flex;
    position: fixed;
    top: 46px;
    right: 12px;
    z-index: 60;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 12px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    color: var(--SmartThemeBodyColor, #e8e8e8);
    background: var(--SmartThemeBlurTintColor, rgba(40, 40, 44, 0.92));
    border: 1px solid var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.18));
    box-shadow: 0 8px 18px -8px rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    cursor: pointer;
}

#WorldInfo.wbv-original > .wbv-back-shelf:hover,
#preview-drawer.wbv-original > .wbv-back-shelf:hover {
    filter: brightness(1.12);
}

/* ---------- 条目就地编辑器 ---------- */

#wbv-root .wbv-toc-row.is-open {
    background: var(--wbv-a1);
    border-color: var(--wbv-a3);
}

#wbv-root .wbv-entry-editor {
    margin: 2px 2px 10px;
    padding: 8px;
    border-radius: 14px;
    background: var(--wbv-s3);
    border: 1px solid var(--wbv-h2);
    box-shadow: inset 0 1px 0 var(--wbv-h1);
    display: flex;
    flex-direction: column;
    gap: 6px;
}

#wbv-root .wbv-ef-heading,
#wbv-root .wbv-ef-placement,
#wbv-root .wbv-ef-grid {
    display: grid;
    gap: 5px 7px;
}

#wbv-root .wbv-ef-heading {
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
}

#wbv-root .wbv-ef-placement {
    grid-template-columns: minmax(0, 1fr);
}

#wbv-root .wbv-ef-placement.is-depth {
    grid-template-columns: minmax(0, 1fr) minmax(48px, 0.32fr) minmax(58px, 0.38fr);
}

#wbv-root .wbv-ef-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
}

#wbv-root .wbv-ef {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: 11px;
    line-height: 1.2;
    color: var(--wbv-ink-2);
}

#wbv-root .wbv-ef[hidden] {
    display: none;
}

#wbv-root .wbv-ef input,
#wbv-root .wbv-ef select,
#wbv-root .wbv-ef textarea {
    width: 100%;
    min-width: 0;
    margin: 0;
    box-sizing: border-box;
    padding: 4px 6px;
    border-radius: 7px;
    font: inherit;
    font-size: 12px;
    color: var(--wbv-ink);
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
}

#wbv-root .wbv-ef input,
#wbv-root .wbv-ef select {
    min-height: 28px;
}

#wbv-root .wbv-ef input:focus,
#wbv-root .wbv-ef select:focus,
#wbv-root .wbv-ef textarea:focus {
    outline: 2px solid var(--wbv-a2);
    outline-offset: 0;
}

#wbv-root .wbv-ef textarea {
    resize: vertical;
    line-height: 1.32;
}

#wbv-root .wbv-ef-uid {
    margin-inline-start: 4px;
    color: var(--wbv-ink-3);
}

#wbv-root .wbv-ef-more {
    min-width: 0;
    border-top: 1px solid var(--wbv-h2);
}

#wbv-root .wbv-ef-more > summary {
    padding: 6px 1px;
    color: var(--wbv-ink);
    font-size: 12px;
    font-weight: 600;
    line-height: 1.3;
    cursor: pointer;
}

#wbv-root .wbv-ef-more > summary:focus-visible,
#wbv-root .wbv-ef-chip:focus-within {
    outline: 2px solid var(--wbv-a3);
    outline-offset: 1px;
}

#wbv-root .wbv-ef-more[open] .wbv-ef-more-body {
    display: grid;
    gap: 6px;
    padding: 2px 0 5px;
}

#wbv-root .wbv-ef-quick-switches,
#wbv-root .wbv-ef-switches {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
}

#wbv-root .wbv-ef-chip {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 24px;
    padding: 0 6px;
    border-radius: 999px;
    font-size: 11px;
    line-height: 1.2;
    white-space: nowrap;
    color: var(--wbv-ink-2);
    background: var(--wbv-s2);
    border: 1px solid var(--wbv-h2);
    cursor: pointer;
    user-select: none;
}

#wbv-root .wbv-ef-quick-switches .wbv-ef-chip {
    min-height: 28px;
}

#wbv-root .wbv-ef-chip input {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    opacity: 0;
}

#wbv-root .wbv-ef-chip::before {
    content: '';
    width: 7px;
    height: 7px;
    border: 1px solid var(--wbv-ink-3);
    border-radius: 50%;
}

#wbv-root .wbv-ef-chip.is-on {
    color: var(--wbv-ink);
    background: var(--wbv-a1);
    border-color: var(--wbv-a3);
}

#wbv-root .wbv-ef-chip.is-on::before {
    background: var(--wbv-accent);
    border-color: var(--wbv-accent);
}

#wbv-root .wbv-ef-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
}

#wbv-root .wbv-ef-dirty-hint {
    display: none;
    margin-right: auto;
    font-size: 10px;
    color: var(--wbv-accent);
}

#wbv-root .wbv-entry-editor.is-dirty .wbv-ef-dirty-hint {
    display: inline;
}

#wbv-root .wbv-entry-editor.is-dirty [data-act='save-entry'] {
    box-shadow: 0 0 0 2px var(--wbv-a2);
}

#wbv-root .wbv-btn.danger {
    color: #e26d6d;
    border-color: color-mix(in srgb, #e26d6d 45%, transparent);
}

/* 弹窗里的危险确认按钮（删除条目） */
.wbv-modal .wbv-modal-actions .is-danger {
    background: color-mix(in srgb, #d64545 30%, transparent);
    border-color: color-mix(in srgb, #d64545 65%, transparent);
    color: #f6c1c1;
}

/* ---------- 弹窗、提示和拖动预览层 ---------- */

#wbv-portal {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    height: 100dvh;
    z-index: 100000;
    pointer-events: none;
    overflow: hidden;
}

#wbv-portal > * {
    pointer-events: auto;
}

/* ---------- 屏幕居中弹窗 ---------- */

#wbv-portal > .wbv-modal {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    margin: auto;
    width: min(calc(100% - 24px), 420px);
    max-height: calc(100vh - 24px);
    max-height: calc(100dvh - 24px);
    overflow: auto;
    overscroll-behavior: contain;
    padding: 16px;
    border-radius: 20px;
    color: var(--wbv-ink);
    font-size: 13px;
    line-height: 1.45;
    background: linear-gradient(160deg, var(--wbv-s6), var(--wbv-tint));
    border: 1px solid var(--wbv-h2);
    box-shadow:
        inset 0 1px 0 var(--wbv-h1),
        0 30px 60px -30px var(--wbv-sh3);
    animation: wbv-pop 0.2s cubic-bezier(0.2, 0.8, 0.3, 1);
    font-family: inherit;
    backdrop-filter: blur(18px) saturate(1.1);
    -webkit-backdrop-filter: blur(18px) saturate(1.1);
}

#wbv-portal > .wbv-modal::backdrop {
    background: rgba(0, 0, 0, 0.48);
}

.wbv-modal *,
.wbv-modal *::before,
.wbv-modal *::after {
    box-sizing: border-box;
}

.wbv-modal button,
.wbv-modal input {
    font-family: inherit;
    color: inherit;
}

.wbv-modal button {
    cursor: pointer;
}

.wbv-modal button:focus-visible,
.wbv-modal input:focus-visible {
    outline: 2px solid var(--wbv-a3);
    outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
    #wbv-portal > .wbv-modal {
        animation: none;
    }
}

@keyframes wbv-pop {
    from {
        opacity: 0;
        transform: translateY(8px) scale(0.98);
    }
    to {
        opacity: 1;
        transform: none;
    }
}

.wbv-modal h3 {
    margin: 0 0 4px;
    font-size: 15px;
    letter-spacing: 0.03em;
}

.wbv-modal p {
    margin: 0 0 10px;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--wbv-ink-3);
}

.wbv-modal input[type='text'] {
    width: 100%;
    height: 36px;
    padding: 0 11px;
    margin: 2px 0 12px;
    border-radius: 10px;
    border: 1px solid var(--wbv-h2);
    background: var(--wbv-s3);
    outline: 0;
    font-size: 13px;
    color: var(--wbv-ink);
}

.wbv-modal input[type='text']:focus {
    border-color: var(--wbv-a3);
    box-shadow: 0 0 0 3px var(--wbv-a1);
}

.wbv-modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 7px;
}

.wbv-modal-actions button {
    height: 32px;
    padding: 0 14px;
    border-radius: 9px;
    font-size: 12px;
    color: var(--wbv-ink-2);
    background: var(--wbv-s3);
    border: 1px solid var(--wbv-h2);
}

.wbv-modal-actions button.primary {
    /* 实心主按钮：墨色底 + 面板色字，黑白主题和彩色主题都不会糊在一起 */
    color: var(--wbv-tint);
    font-weight: 600;
    background: var(--wbv-ink);
    border-color: var(--wbv-ink);
}

.wbv-color-form [hidden] {
    display: none;
}

.wbv-color-form .wbv-color-option {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    margin-bottom: 6px;
    padding: 4px 10px;
    border: 1px solid var(--wbv-h2);
    border-radius: 10px;
    background: var(--wbv-s3);
    cursor: pointer;
}

.wbv-color-form .wbv-color-field {
    display: grid;
    grid-template-columns: auto 44px minmax(0, 1fr);
    gap: 9px;
    min-height: 52px;
    margin-bottom: 0;
}

.wbv-color-form input[type='color'] {
    width: 44px;
    height: 34px;
    margin: 0;
    padding: 2px;
    cursor: pointer;
}

.wbv-modal .wbv-color-form .wbv-color-code {
    width: 100%;
    min-width: 0;
    height: 34px;
    margin: 0;
    padding: 0 9px;
    border: 1px solid var(--wbv-h2);
    border-radius: 8px;
    background: var(--wbv-s2);
    color: var(--wbv-ink);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
}

.wbv-color-form .wbv-color-code[aria-invalid='true'] {
    border-color: var(--warning, #e67f7f);
}

.wbv-color-form .wbv-color-error {
    margin: 5px 0 0;
    color: var(--warning, #e67f7f);
    font-size: 10.5px;
}

.wbv-color-form input[type='checkbox'] {
    appearance: auto;
    -webkit-appearance: auto;
    width: 18px;
    height: 18px;
    margin: 0;
}

.wbv-color-form .wbv-modal-actions {
    margin-top: 12px;
}

.wbv-color-form .wbv-modal-actions button {
    height: 40px;
}

.wbv-color-form .wbv-modal-actions button:disabled,
.wbv-color-form .wbv-palette-save-row button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.wbv-color-form .wbv-palette-save-row {
    display: flex;
    justify-content: flex-start;
    margin-top: 9px;
}

.wbv-color-form .wbv-palette-save-row .wbv-btn {
    height: 34px;
}

.wbv-color-form .wbv-saved-palettes {
    margin-top: 11px;
}

.wbv-color-form .wbv-saved-palettes-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 3px;
    color: var(--wbv-ink-2);
    font-size: 11px;
    font-weight: 600;
}

.wbv-color-form .wbv-saved-palettes-heading small {
    color: var(--wbv-ink-4);
    font-size: 9px;
    font-weight: 400;
    text-align: right;
}

.wbv-color-form .wbv-palette-list {
    display: flex;
    gap: 8px;
    min-height: 86px;
    padding: 9px 3px 4px;
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-inline: contain;
    scrollbar-width: thin;
}

.wbv-color-form .wbv-palette-item {
    position: relative;
    flex: 0 0 72px;
    min-height: 72px;
}

.wbv-color-form .wbv-palette-select {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 72px;
    height: 72px;
    padding: 8px 4px 4px;
    border: 1px solid var(--wbv-h2);
    border-radius: 11px;
    background: var(--wbv-s2);
    transition: transform 0.16s ease, background 0.16s ease, border-color 0.16s ease;
}

.wbv-color-form .wbv-palette-select:hover {
    transform: translateY(-1px);
    background: var(--wbv-s4);
    border-color: var(--wbv-a3);
}

.wbv-color-form .wbv-palette-swatch {
    width: 38px;
    height: 26px;
    border: 1px solid var(--wbv-h3);
    border-radius: 8px;
    background: var(--wbv-swatch, #888);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 4px 8px -5px var(--wbv-sh2);
}

.wbv-color-form .wbv-palette-code {
    color: var(--wbv-ink-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 9px;
    letter-spacing: 0.02em;
}

.wbv-color-form .wbv-palette-delete {
    position: absolute;
    top: -5px;
    right: -4px;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 21px;
    height: 21px;
    padding: 0;
    border: 1px solid var(--wbv-h2);
    border-radius: 50%;
    background: var(--wbv-s6);
    color: var(--wbv-ink-2);
    font-size: 15px;
    line-height: 1;
}

.wbv-color-form .wbv-palette-delete:hover {
    background: color-mix(in srgb, #d64545 35%, var(--wbv-s6));
    color: var(--wbv-ink);
}

.wbv-color-form .wbv-palette-empty {
    display: flex;
    align-items: center;
    min-width: 100%;
    padding: 0 8px;
    color: var(--wbv-ink-4);
    font-size: 10.5px;
}

/* ---------- 书模预览 ---------- */

.wbv-model-carousel {
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr) 36px;
    align-items: center;
    gap: 8px;
}

.wbv-model-carousel > button {
    width: 100%;
    height: 40px;
    padding: 0;
    border: 1px solid var(--wbv-h2);
    border-radius: 999px;
    background: var(--wbv-s3);
    font-size: 23px;
    line-height: 1;
}

.wbv-model-carousel > button:hover {
    background: var(--wbv-a2);
}

.wbv-model-preview {
    display: grid;
    place-items: center;
    height: clamp(135px, 39vh, 216px);
    height: clamp(135px, 39dvh, 216px);
    padding: 10px;
    border: 1px solid var(--wbv-h2);
    border-radius: 12px;
    background: radial-gradient(ellipse at 50% 28%, var(--wbv-h2), var(--wbv-s2) 75%);
}

.wbv-model-sample {
    width: min(100%, calc(clamp(110px, 32vh, 182px) * var(--wbv-book-shape)));
    width: min(100%, calc(clamp(110px, 32dvh, 182px) * var(--wbv-book-shape)));
    box-shadow: 0 12px 19px -9px var(--wbv-sh3);
}

.wbv-model-actions {
    flex-wrap: wrap;
}

.wbv-model-info {
    min-height: 84px;
    margin: 10px 0 6px;
    text-align: center;
}

.wbv-model-info strong {
    font-size: 14px;
}

.wbv-model-info p {
    margin: 2px 0 0;
}

.wbv-model-info [data-role='model-ratio'] {
    color: var(--wbv-ink-2);
}

.wbv-modal .wbv-model-error {
    color: var(--warning, #e67f7f);
    margin-bottom: 8px;
}

/* ---------- 裁切器 ---------- */

.wbv-crop-stage {
    position: relative;
    width: min(100%, 292px, calc(50vh * var(--wbv-book-shape)));
    width: min(100%, 292px, calc(50dvh * var(--wbv-book-shape)));
    aspect-ratio: var(--wbv-book-ratio);
    margin: 4px auto 10px;
    border-radius: 8px;
    background: var(--wbv-s2);
    overflow: hidden;
    touch-action: none;
    box-shadow:
        0 0 0 1px var(--wbv-h2),
        0 14px 30px -22px var(--wbv-sh2);
    cursor: grab;
}

.wbv-crop-stage:active {
    cursor: grabbing;
}

.wbv-crop-stage canvas {
    display: block;
    width: 100%;
    height: 100%;
}

.wbv-crop-stage .wbv-crop-frame {
    position: absolute;
    inset: 0;
    pointer-events: none;
    border: 1px solid var(--wbv-h2);
    box-shadow: inset 0 0 0 1px var(--wbv-h2);
    background:
        linear-gradient(90deg, var(--wbv-h2) 1px, transparent 1px) 33.33% 0 / 33.33% 100% no-repeat,
        linear-gradient(90deg, var(--wbv-h2) 1px, transparent 1px) 66.66% 0 / 33.33% 100% no-repeat,
        linear-gradient(0deg, var(--wbv-h2) 1px, transparent 1px) 0 33.33% / 100% 33.33% no-repeat,
        linear-gradient(0deg, var(--wbv-h2) 1px, transparent 1px) 0 66.66% / 100% 33.33% no-repeat;
}

.wbv-crop-empty {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    color: var(--wbv-ink-3);
    letter-spacing: 0.06em;
}

.wbv-crop-tools {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
}

.wbv-crop-tools .wbv-crop-label {
    flex: 0 0 auto;
    font-size: 10px;
    color: var(--wbv-ink-3);
    white-space: nowrap;
}

.wbv-crop-tools input[type='range'] {
    flex: 1 1 auto;
    min-width: 0;
    accent-color: var(--wbv-a4);
}

.wbv-crop-tools .wbv-btn {
    flex: 0 0 auto;
    height: 28px;
    padding: 0 10px;
    border-radius: 8px;
    font-size: 11px;
    background: var(--wbv-s3);
    border: 1px solid var(--wbv-h2);
}

.wbv-file-note {
    margin: 0 0 8px;
    font-size: 10.5px;
    color: var(--wbv-ink-3);
    text-align: center;
}

/* ---------- 提示条 ---------- */

.wbv-toast {
    position: absolute;
    left: 50%;
    bottom: calc(26px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    max-width: 82vw;
    padding: 9px 15px;
    border-radius: 999px;
    font-size: 12px;
    color: var(--wbv-ink);
    background: var(--wbv-s6);
    border: 1px solid var(--wbv-h2);
    box-shadow: 0 12px 30px -18px var(--wbv-sh2);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.2s ease, transform 0.2s ease;
}

.wbv-toast.show {
    opacity: 1;
    transform: translateX(-50%) translateY(-2px);
}

/* ---------- 预览专用原版书页 ---------- */

.wbv-preview-original {
    display: none;
    margin: 10px 0 4px;
    padding: 12px 10px;
    border-radius: 18px;
    background: var(--wbv-s1);
    border: 1px solid var(--wbv-h2);
}

#preview-drawer.wbv-reading .wbv-preview-original {
    display: block;
}

.wbv-preview-page {
    margin-bottom: 8px;
    padding: 9px 10px;
    border-radius: 13px;
    background: var(--wbv-s4);
    border: 1px solid var(--wbv-h2);
    box-shadow: 0 10px 22px -22px var(--wbv-sh2);
}

.wbv-preview-page header {
    display: flex;
    align-items: center;
    gap: 7px;
}

.wbv-preview-page header b {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--wbv-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.wbv-preview-page header small {
    flex: 0 0 auto;
    font-size: 9.5px;
    color: var(--wbv-ink-3);
}

.wbv-preview-page .wbv-page-keys {
    margin-top: 2px;
    font-size: 9.5px;
    color: var(--wbv-ink-3);
}

.wbv-preview-page .wbv-page-body {
    display: none;
    margin-top: 6px;
    font-size: 11px;
    line-height: 1.6;
    color: var(--wbv-ink-2);
    white-space: pre-wrap;
}

.wbv-preview-page.open .wbv-page-body {
    display: block;
}

.wbv-preview-page.is-off {
    opacity: 0.6;
}

.wbv-preview-page .wbv-page-toggle {
    flex: 0 0 auto;
    width: 30px;
    height: 18px;
    border-radius: 999px;
    position: relative;
    background: var(--wbv-a4);
}

.wbv-preview-page .wbv-page-toggle::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 14px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--wbv-ink);
    box-shadow: 0 1px 3px var(--wbv-sh1);
}

.wbv-preview-page.is-off .wbv-page-toggle {
    background: var(--wbv-h3);
}

.wbv-preview-page.is-off .wbv-page-toggle::after {
    left: 2px;
}

/* ---------- 响应式 ---------- */

@media (max-width: 520px) {
    #wbv-root {
        padding: 10px 8px 13px;
        border-radius: 19px;
    }

    #wbv-root .wbv-bookname {
        font-size: 16px;
    }

    #wbv-root .wbv-grid {
        gap: 16px;
        padding: 12px 8px 10px;
    }

    #wbv-root .wbv-spine-title {
        font-size: 10px;
        letter-spacing: 0.08em;
    }

    #wbv-root .wbv-detail {
        align-items: flex-start;
    }

    #wbv-root .wbv-mini {
        width: 48px;
    }

    #wbv-root .wbv-chip {
        height: 26px;
        padding: 0 8px;
        font-size: 11px;
    }

    #wbv-root .wbv-toc-badge {
        display: none;
    }
}

@media (orientation: landscape) and (min-width: 768px) and (pointer: coarse) {
    #wbv-root .wbv-grid {
        gap: 24px;
        padding-inline: 16px;
    }
}

/* 原版设置默认收起 */
#wiTopBlock.wbv-original-hidden {
    display: none !important;
}

/* ---------- 排序手势与跨层投放 ---------- */

#wbv-root [data-act='sort'],
#wbv-root [data-act='book-model'],
#wbv-root [data-act='independent-book-model'] {
    border-radius: 999px;
}

#wbv-sort-hint {
    margin: 0 0 8px;
    color: var(--wbv-ink-2);
    font-size: 11.5px;
}

#wbv-root.wbv-sorting [data-book] {
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    cursor: grab;
}

#wbv-root.wbv-sorting .wbv-shelf-row {
    justify-content: safe center;
}

#wbv-root.wbv-sorting .wbv-pager button {
    width: 36px;
    height: 34px;
}

#wbv-root .wbv-pager .wbv-sort-hover {
    background: var(--wbv-a2);
    border-color: var(--wbv-accent);
    color: var(--wbv-ink);
}

#wbv-root .wbv-sort-source {
    opacity: 0.4;
}

#wbv-root .wbv-sort-before {
    outline: 2px solid var(--wbv-accent);
    box-shadow: -5px 0 var(--wbv-accent);
}

#wbv-root .wbv-sort-after {
    outline: 2px solid var(--wbv-accent);
    box-shadow: 5px 0 var(--wbv-accent);
}

#wbv-portal > .wbv-sort-ghost {
    position: absolute;
    top: 0;
    left: 0;
    box-sizing: border-box;
    max-width: min(50vw, 240px);
    padding: 6px 11px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    border: 1px solid var(--wbv-accent);
    border-radius: 999px;
    background: var(--wbv-tint);
    color: var(--wbv-ink);
    font-size: 12px;
    pointer-events: none;
}

.wbv-modal [data-role="prompt-error"] {
    color: var(--warning, #e67f7f);
    margin: 5px 0 0;
}

/* 防误关由扩展接管；停用后恢复酒馆原有的固定按钮。 */
#WorldInfo.wbv-keep-open #WI_panel_pin_div {
    display: none;
}
