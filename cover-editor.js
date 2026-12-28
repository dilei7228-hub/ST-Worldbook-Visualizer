/* 本地封面项目和素材库。预览图与可编辑源稿同时提交，不占用 localStorage。 */
export function createCoverLibrary(account) {
    const previews = new Map();
    let connection, initialLoad, closed = false;
    let db;

    function open() {
        if (closed) return Promise.reject(new Error('封面存储已关闭。'));
        connection ??= new Promise((resolve, reject) => {
            const request = indexedDB.open(`wbv-cover-studio:${account || 'default-user'}`, 1);
            request.onupgradeneeded = () => {
                request.result.createObjectStore('projects');
                request.result.createObjectStore('previews');
                request.result.createObjectStore('assets', { keyPath: 'id' });
            };
            request.onblocked = () => reject(new Error('封面存储被其他标签页占用，请关闭后重试。'));
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                if (closed || db) {
                    request.result.close();
                    reject(new Error('封面存储已关闭。'));
                    return;
                }
                db = request.result;
                db.onversionchange = () => { db.close(); db = null; connection = null; };
                resolve(db);
            };
        }).catch((error) => { connection = null; throw error; });
        return connection;
    }

    async function transaction(stores, mode, run) {
        const database = await open();
        if (closed) throw new Error('封面存储已关闭。');
        return new Promise((resolve, reject) => {
            const tx = database.transaction(stores, mode);
            let result;
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(tx.error ?? new Error('没有写入封面存储。'));
            try {
                run((name) => tx.objectStore(name), (value) => { result = value; });
            } catch (error) {
                tx.abort();
                reject(error);
            }
        });
    }

    function read(store, key) {
        return transaction(store, 'readonly', (use, done) => {
            const request = key === undefined ? use(store).getAll() : use(store).get(key);
            request.onsuccess = () => done(request.result);
        });
    }

    function putPreview(name, value) {
        const old = previews.get(name)?.url;
        if (old) URL.revokeObjectURL(old);
        previews.set(name, { url: value?.blob ? URL.createObjectURL(value.blob) : '', modelId: value?.modelId });
    }

    function load() {
        initialLoad ??= transaction('previews', 'readonly', (use) => {
            const request = use('previews').openCursor();
            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor || closed) return;
                putPreview(cursor.key, cursor.value);
                cursor.continue();
            };
        }).catch((error) => { initialLoad = null; throw error; });
        return initialLoad;
    }

    async function save(name, project, preview) {
        await load();
        const record = { blob: preview, modelId: project.modelId };
        await transaction(['projects', 'previews'], 'readwrite', (use) => {
            use('projects').put(project, name);
            use('previews').put(record, name);
        });
        if (!closed) putPreview(name, record);
    }

    async function remove(name) {
        await load();
        await transaction(['projects', 'previews'], 'readwrite', (use) => {
            use('projects').delete(name);
            use('previews').delete(name);
        });
        if (!closed) {
            putPreview(name, null);
            previews.delete(name);
        }
    }

    async function rename(from, to) {
        await load();
        const exists = await transaction(['projects', 'previews'], 'readwrite', (use, done) => {
            const projects = use('projects');
            const previewStore = use('previews');
            const project = projects.get(from);
            project.onsuccess = () => {
                if (project.result === undefined) return;
                projects.put(project.result, to);
                projects.delete(from);
                const picture = previewStore.get(from);
                picture.onsuccess = () => {
                    previewStore.put(picture.result ?? null, to);
                    previewStore.delete(from);
                    done(true);
                };
            };
        });
        if (exists && !closed) {
            const replaced = previews.get(to)?.url;
            if (replaced) URL.revokeObjectURL(replaced);
            previews.set(to, previews.get(from) ?? { url: '' });
            previews.delete(from);
        }
    }

    return {
        load, save, remove, rename,
        has: (name) => previews.has(name),
        preview: (name) => previews.get(name)?.url ?? '',
        modelOf: (name) => previews.get(name)?.modelId,
        project: (name) => read('projects', name),
        assets: () => read('assets'),
        addAsset: (asset) => transaction('assets', 'readwrite', (use) => use('assets').put(asset)),
        close() {
            closed = true;
            db?.close();
            for (const { url } of previews.values()) if (url) URL.revokeObjectURL(url);
            previews.clear();
        },
    };
}

const PRESETS = {
    classic: ['经典 · 衬线', '"Songti SC", SimSun, "Noto Serif CJK SC", Georgia, serif', 600, 'normal'],
    handwritten: ['手写 · 楷体', '"Kaiti SC", KaiTi, STKaiti, "AR PL UKai CN", cursive', 400, 'italic'],
    cute: ['可爱 · 圆润', '"Hiragino Maru Gothic ProN", YouYuan, "PingFang SC", "Microsoft YaHei", sans-serif', 700, 'normal'],
    retro: ['复古 · 打字机', '"Courier New", "FangSong", "Noto Serif CJK SC", monospace', 400, 'normal'],
    punk: ['朋克 · 粗斜体', 'Impact, "Arial Black", "Microsoft YaHei", sans-serif', 900, 'italic'],
};
const MAX_LAYERS = 24;
const WIDTH = 640;
const within = (value, low, high) => Math.min(high, Math.max(low, value));
const makeId = () => globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

function canvasBlob(canvas, type = 'image/png', quality) {
    return new Promise((resolve, reject) => canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('无法生成封面图片。'));
    }, type, quality));
}

async function decodeImage(source) {
    const url = source instanceof Blob ? URL.createObjectURL(source) : source;
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        if (!image.naturalWidth || !image.naturalHeight) throw new Error('图片没有有效尺寸。');
        return image;
    } finally {
        if (source instanceof Blob) URL.revokeObjectURL(url);
    }
}

async function prepareImage(file) {
    const format = /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name);
    if (!format || file.type === 'image/svg+xml') throw new Error('请选择 PNG、JPG、WebP、GIF、AVIF 或 BMP 图片。');
    if (!file.size || file.size > 16 * 1024 * 1024) throw new Error('请选择不超过 16 MB 的非空图片。');
    const image = await decodeImage(file);
    const { naturalWidth: w, naturalHeight: h } = image;
    if (w * h > 40_000_000) throw new Error('图片尺寸过大，请先缩小后再上传。');
    const scale = Math.min(1, 1600 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await canvasBlob(canvas, 'image/webp', .92);
    return { id: makeId(), kind: 'image', name: file.name, blob, width: canvas.width, height: canvas.height };
}

export function openCoverEditor({ name, modelId, modelName, oldCover, library, modal, frame, isCurrent, apply }) {
    const { body, close, onDismiss } = modal(`
        <header class="wbv-cover-head">
            <div><h3>封面编辑</h3><p data-cover="name"></p></div>
            <button type="button" data-cover="close" aria-label="关闭封面编辑" autofocus>×</button>
        </header>
        <div class="wbv-cover-workspace">
            <div class="wbv-cover-stage">
                <div class="wbv-cover-frame" data-cover="frame"></div>
                <p data-cover="model"></p>
                <p class="wbv-cover-stage-note">拖动内容移动；选中图片后拖右下角缩放。</p>
            </div>
            <div class="wbv-cover-inspector" data-cover="inspector" inert>
                <nav class="wbv-cover-tabs" aria-label="封面编辑工具">
                    <button type="button" data-cover-tab="background" aria-pressed="true">背景</button>
                    <button type="button" data-cover-tab="assets" aria-pressed="false">素材库</button>
                    <button type="button" data-cover-tab="text" aria-pressed="false">文字</button>
                </nav>
                <section data-cover-panel="background" aria-label="背景">
                    <div class="wbv-cover-toolbar">
                        <button type="button" data-cover="pick-background">上传背景图</button>
                        <button type="button" data-cover="remove-background">移除背景</button>
                    </div>
                    <p data-cover="background-name"></p>
                    <p>背景按原比例居中铺满正面，超出的部分会裁切；不改变书脊和页边。</p>
                </section>
                <section data-cover-panel="assets" aria-label="素材库" hidden>
                    <div class="wbv-cover-toolbar"><button type="button" data-cover="pick-image">上传素材</button></div>
                    <p>素材保存在当前浏览器；点击缩略图可添加到本书，多本书可复用。</p>
                    <div class="wbv-cover-assets" data-cover="assets"></div>
                </section>
                <section data-cover-panel="text" aria-label="文字" hidden>
                    <div class="wbv-cover-toolbar">
                        <button type="button" data-cover="add-text">添加文字</button>
                        <button type="button" data-cover="pick-font">上传字体</button>
                    </div>
                    <p>预设支持系统字体回退；也可上传单个 TTF、OTF、WOFF 或 WOFF2 字体文件。</p>
                </section>
                <div class="wbv-cover-properties" data-cover="properties" hidden>
                    <div data-cover="text-properties" hidden>
                        <label>文字内容<textarea data-cover="text" rows="2" maxlength="120"></textarea></label>
                        <div class="wbv-cover-fields">
                            <label>字体<select data-cover="font"></select></label>
                            <label>文字颜色<input type="color" data-cover="color" value="#ffffff"></label>
                        </div>
                    </div>
                    <label class="wbv-cover-size"><span data-cover="size-label">大小</span>
                        <input type="range" data-cover="size" aria-label="选中内容的大小">
                    </label>
                    <button type="button" data-cover="remove-layer">移除选中内容</button>
                </div>
                <div class="wbv-cover-layers" aria-label="已添加的内容">
                    <label>已添加的内容<select data-cover="layers"><option value="">未选择</option></select></label>
                </div>
            </div>
        </div>
        <div class="wbv-cover-status" data-cover="status" role="status">正在打开本地封面库…</div>
        <footer class="wbv-cover-footer">
            <span>只应用到本书 · 图片和字体不上传</span>
            <div class="wbv-cover-toolbar">
                <button type="button" data-cover="cancel">取消</button>
                <button type="button" data-cover="apply" class="primary" disabled>保存并应用</button>
            </div>
        </footer>
        <input type="file" data-cover="background-file" accept=".png,.jpg,.jpeg,.webp,.gif,.avif,.bmp" hidden>
        <input type="file" data-cover="image-file" accept=".png,.jpg,.jpeg,.webp,.gif,.avif,.bmp" hidden>
        <input type="file" data-cover="font-file" accept=".ttf,.otf,.woff,.woff2" hidden>
    `, 'wbv-modal-cover');
    const get = (key) => body.querySelector(`[data-cover="${key}"]`);
    const canvas = document.createElement('canvas');
    canvas.className = 'wbv-cover-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '封面预览。选中内容后可用方向键移动。');
    const ctx = canvas.getContext('2d');
    const tabs = [...body.querySelectorAll('[data-cover-tab]')];
    const panels = [...body.querySelectorAll('[data-cover-panel]')];
    const images = new Map();
    const typefaces = new Map();
    const thumbnails = new Set();
    let assets = new Map(), draft = { background: null, layers: [] };
    let tab = 'background', selected = '', drag = null, hits = [];
    let ready = false, working = false, disposed = false;

    get('name').textContent = `「${name}」 · 仅编辑本书`;
    get('model').textContent = `书模：${modelName}`;
    const current = () => !disposed && isCurrent();
    const activeLayer = () => draft.layers.find((layer) => layer.id === selected);
    const status = (text = '', error = false) => {
        get('status').textContent = text;
        get('status').classList.toggle('is-error', error);
    };
    function lock(busy) {
        working = busy;
        get('inspector').inert = busy || !ready;
        get('apply').disabled = busy || !ready;
        body.toggleAttribute('aria-busy', busy);
    }
    const dismiss = () => {
        if (disposed) return;
        disposed = true;
        for (const url of thumbnails) URL.revokeObjectURL(url);
        for (const face of typefaces.values()) document.fonts.delete(face);
        close();
    };
    onDismiss(dismiss);
    const requestDismiss = () => { if (!working || !isCurrent()) dismiss(); };
    get('close').addEventListener('click', requestDismiss);
    get('cancel').addEventListener('click', requestDismiss);
    body.addEventListener('cancel', (event) => {
        if (working && isCurrent()) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, { capture: true });

    function setFrame() {
        const holder = get('frame');
        holder.innerHTML = frame(Boolean(draft.background || draft.layers.length));
        const face = holder.querySelector('.wbv-book-cover');
        if (!face) return;
        face.parentElement.removeAttribute('aria-hidden');
        const style = getComputedStyle(face);
        const ratio = (parseFloat(style.width) / parseFloat(style.height)) || .7;
        canvas.width = WIDTH;
        canvas.height = Math.round(WIDTH / within(ratio, .3, 2));
        face.append(canvas);
        redraw();
    }
    body.addEventListener('wbv-theme-changed', setFrame);

    function showTab(value) {
        tab = value;
        for (const button of tabs) button.setAttribute('aria-pressed', String(button.dataset.coverTab === tab));
        for (const panel of panels) panel.hidden = panel.dataset.coverPanel !== tab;
    }
    for (const button of tabs) button.addEventListener('click', () => showTab(button.dataset.coverTab));

    function updateAssets() {
        const grid = get('assets');
        grid.replaceChildren();
        for (const url of thumbnails) URL.revokeObjectURL(url);
        thumbnails.clear();
        for (const asset of [...assets.values()].reverse()) {
            if (asset.kind !== 'image') continue;
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.asset = asset.id;
            button.title = `添加 ${asset.name}`;
            const image = document.createElement('img');
            image.alt = '';
            image.loading = 'lazy';
            image.src = URL.createObjectURL(asset.blob);
            thumbnails.add(image.src);
            const label = document.createElement('span');
            label.textContent = asset.name;
            button.append(image, label);
            grid.append(button);
        }
        if (!grid.childElementCount) grid.textContent = '还没有素材。';
        const select = get('font');
        select.replaceChildren(...Object.entries(PRESETS).map(([id, [label]]) => new Option(label, id)));
        for (const asset of assets.values()) {
            if (asset.kind === 'font') select.add(new Option(`自定义 · ${asset.name}`, asset.id));
        }
    }

    function updateControls() {
        const layer = activeLayer();
        const text = layer?.kind === 'text';
        get('properties').hidden = !layer;
        get('text-properties').hidden = !text;
        get('background-name').textContent = draft.background?.name ?? '未设置背景图';
        get('remove-background').disabled = !draft.background;
        const select = get('layers');
        const options = [new Option('未选择', '')];
        draft.layers.forEach((item, index) => options.push(new Option(
            `${index + 1}. ${item.kind === 'text' ? item.text.trim().slice(0, 36) || '（空文字）' : assets.get(item.asset)?.name || '图片'}`, item.id)));
        select.replaceChildren(...options);
        select.value = selected;
        if (!layer) return;
        const size = get('size');
        size.min = text ? '12' : '6';
        size.max = text ? '135' : '96';
        size.value = String(layer.size);
        get('size-label').textContent = text ? `字号 · ${Math.round(layer.size)}` : `大小 · ${Math.round(layer.size)}%`;
        if (text) {
            if (get('text').value !== layer.text) get('text').value = layer.text;
            get('font').value = layer.font;
            get('color').value = layer.color;
        }
    }

    function selectLayer(id) {
        selected = id;
        if (activeLayer()) showTab(activeLayer().kind === 'text' ? 'text' : 'assets');
        updateControls();
        redraw();
    }

    async function ensureFont(id) {
        if (Object.hasOwn(PRESETS, id) || typefaces.has(id)) return;
        const asset = assets.get(id);
        if (!asset) throw new Error('没有找到这款自定义字体。');
        const face = await new FontFace(`wbv-cover-${id}`, await asset.blob.arrayBuffer()).load();
        if (!current()) return;
        document.fonts.add(face);
        typefaces.set(id, face);
    }

    async function ensureImage(asset) {
        if (asset && !images.has(asset.id)) images.set(asset.id, await decodeImage(asset.blob ?? asset.source));
    }

    function textLayout(context, layer, maxW, maxH) {
        const [,, weight, style] = PRESETS[layer.font] || ['', '', 400, 'normal'];
        const family = PRESETS[layer.font]?.[1] ?? `"wbv-cover-${layer.font}", sans-serif`;
        const lines = layer.text.replace(/\r/g, '').split('\n').slice(0, 6);
        const measured = (size) => {
            context.font = `${style} ${weight} ${size}px ${family}`;
            const ink = lines.map((line) => context.measureText(line));
            const left = Math.max(0, ...ink.map((m) => m.actualBoundingBoxLeft || 0));
            const right = Math.max(3, ...ink.map((m) => Math.max(m.width, m.actualBoundingBoxRight || 0)));
            const ascent = Math.max(size * .84, ...ink.map((m) => m.actualBoundingBoxAscent || 0));
            const descent = Math.max(size * .25, ...ink.map((m) => m.actualBoundingBoxDescent || 0));
            const leading = Math.max(size * 1.17, ascent + descent + size * .07);
            return { w: left + right + 4, h: ascent + descent + (lines.length - 1) * leading + 4, left, ascent, leading, lines };
        };
        const natural = measured(layer.size);
        const fit = Math.min(1, (maxW - 5) / natural.w, (maxH - 5) / natural.h);
        return fit < 1 ? measured(layer.size * fit) : natural;
    }

    function redraw(editing = true) {
        if (!ctx) return;
        const { width: w, height: h } = canvas;
        const pad = Math.min(w, h) * .035;
        const leftPad = modelId === 'cloth' ? Math.max(pad, w * .13) : pad;
        ctx.clearRect(0, 0, w, h);
        const background = images.get(draft.background?.id);
        if (background) {
            const scale = Math.max(w / background.naturalWidth, h / background.naturalHeight);
            const bw = background.naturalWidth * scale, bh = background.naturalHeight * scale;
            ctx.drawImage(background, (w - bw) / 2, (h - bh) / 2, bw, bh);
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(leftPad, pad, w - leftPad - pad, h - 2 * pad);
        ctx.clip();
        hits = [];
        for (const layer of draft.layers) {
            const maxW = w - leftPad - pad, maxH = h - 2 * pad;
            const image = layer.kind === 'image' ? images.get(layer.asset) : null;
            if (layer.kind === 'image' && !image) continue;
            ctx.textBaseline = 'alphabetic';
            ctx.textAlign = 'left';
            const text = !image && textLayout(ctx, layer, maxW, maxH);
            const aspect = image ? image.naturalWidth / image.naturalHeight : 1;
            const width = text ? text.w : Math.min(w * layer.size / 100, maxW, maxH * aspect);
            const height = text ? text.h : width / aspect;
            const x = within(layer.x * w - width / 2, leftPad, w - pad - width);
            const y = within(layer.y * h - height / 2, pad, h - pad - height);
            // 把实际位置写回：拉到边缘时立刻停住，不把坐标留在书模外。
            layer.x = (x + width / 2) / w;
            layer.y = (y + height / 2) / h;
            hits.push({ layer, x, y, width, height });
            if (image) ctx.drawImage(image, x, y, width, height);
            else {
                ctx.fillStyle = layer.color;
                text.lines.forEach((line, i) => ctx.fillText(line, x + text.left + 2, y + text.ascent + 2 + i * text.leading));
            }
        }
        ctx.restore();
        if (!editing) return;
        ctx.save();
        ctx.strokeStyle = 'rgba(0,0,0,.52)';
        ctx.lineWidth = 4;
        ctx.strokeRect(leftPad, pad, w - leftPad - pad, h - 2 * pad);
        ctx.strokeStyle = 'rgba(255,255,255,.64)';
        ctx.lineWidth = 2;
        ctx.setLineDash([9, 7]);
        ctx.strokeRect(leftPad, pad, w - leftPad - pad, h - 2 * pad);
        const hit = hits.find(({ layer }) => layer.id === selected);
        if (hit) {
            ctx.setLineDash([]);
            ctx.lineWidth = 5;
            ctx.strokeStyle = '#151515';
            ctx.strokeRect(hit.x, hit.y, hit.width, hit.height);
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#ffffff';
            ctx.strokeRect(hit.x, hit.y, hit.width, hit.height);
            if (hit.layer.kind === 'image') {
                const size = handleRadius();
                ctx.fillStyle = '#151515';
                ctx.fillRect(hit.x + hit.width - size, hit.y + hit.height - size, size, size);
                ctx.strokeRect(hit.x + hit.width - size, hit.y + hit.height - size, size, size);
            }
        }
        ctx.restore();
    }

    function handleRadius() {
        return within(9 * canvas.width / (canvas.clientWidth || WIDTH), 14, 58);
    }

    function roomForLayer() {
        if (draft.layers.length < MAX_LAYERS) return true;
        status(`一本书最多添加 ${MAX_LAYERS} 个素材或文字。`, true);
        return false;
    }

    async function task(action, message) {
        if (working || !current()) return;
        lock(true);
        status(message);
        try {
            await action();
            if (current()) status();
        } catch (error) {
            console.warn('[WBV] 封面编辑操作失败', error);
            if (current()) status(error.name === 'QuotaExceededError' ? '浏览器储存空间不足，未能保存。'
                : error.name === 'EncodingError' ? '文件无法读取，请确认图片或字体格式。'
                    : error.message || '未能读写浏览器封面库。', true);
        } finally {
            if (current()) lock(false);
        }
    }

    async function addImage(asset) {
        await ensureImage(asset);
        if (!current()) return;
        const layer = { id: makeId(), kind: 'image', asset: asset.id, x: .5, y: .5, size: 36 };
        draft.layers.push(layer);
        setFrame();
        selectLayer(layer.id);
    }

    function pick(kind, fileHandler) {
        const input = get(`${kind}-file`);
        get(`pick-${kind}`).addEventListener('click', () => input.click());
        input.addEventListener('change', () => {
            const file = input.files[0];
            input.value = '';
            if (file) void task(() => fileHandler(file), '正在读取文件…');
        });
    }
    pick('background', async (file) => {
        const asset = await prepareImage(file);
        await ensureImage(asset);
        if (!current()) return;
        if (draft.background) images.delete(draft.background.id);
        draft.background = asset;
        updateControls();
        setFrame();
    });
    pick('image', async (file) => {
        const asset = await prepareImage(file);
        if (!current()) return;
        await library.addAsset(asset);
        if (!current()) return;
        assets.set(asset.id, asset);
        updateAssets();
        updateControls();
        // 上传先入素材库，再尝试加入当前封面；图层已满时仍能在素材库找到它。
        if (draft.layers.length < MAX_LAYERS) await addImage(asset);
    });
    pick('font', async (file) => {
        if (!/\.(woff2?|ttf|otf)$/i.test(file.name) || !file.size || file.size > 20 * 1024 * 1024) {
            throw new Error('请选择不超过 20 MB 的 TTF、OTF、WOFF 或 WOFF2 字体文件。');
        }
        const asset = { id: makeId(), kind: 'font', name: file.name, blob: file };
        assets.set(asset.id, asset);
        try {
            await ensureFont(asset.id);
            if (!current()) return;
            await library.addAsset(asset);
        } catch (error) {
            assets.delete(asset.id);
            if (typefaces.has(asset.id)) document.fonts.delete(typefaces.get(asset.id));
            typefaces.delete(asset.id);
            throw error;
        }
        if (!current()) return;
        if (activeLayer()?.kind === 'text') activeLayer().font = asset.id;
        updateAssets();
        updateControls();
        redraw();
    });

    get('remove-background').addEventListener('click', () => {
        if (draft.background) images.delete(draft.background.id);
        draft.background = null;
        setFrame();
        updateControls();
    });
    get('assets').addEventListener('click', (event) => {
        const button = event.target.closest('[data-asset]');
        if (button && roomForLayer()) void task(() => addImage(assets.get(button.dataset.asset)), '正在加入素材…');
    });
    get('add-text').addEventListener('click', () => {
        if (!roomForLayer()) return;
        const layer = { id: makeId(), kind: 'text', text: '输入文字', font: 'classic', color: '#ffffff', x: .5, y: .35, size: 52 };
        draft.layers.push(layer);
        setFrame();
        selectLayer(layer.id);
        get('text').focus();
        get('text').select();
    });
    get('text').addEventListener('input', (event) => {
        const layer = activeLayer();
        if (layer?.kind !== 'text') return;
        layer.text = event.target.value.split('\n').slice(0, 6).join('\n');
        updateControls();
        redraw();
    });
    get('font').addEventListener('change', (event) => {
        const layer = activeLayer(), font = event.target.value;
        if (layer?.kind !== 'text') return;
        void task(async () => {
            try {
                await ensureFont(font);
                if (current()) layer.font = font;
            } finally {
                if (current()) { updateControls(); redraw(); }
            }
        }, '正在载入字体…');
    });
    for (const prop of ['size', 'color']) get(prop).addEventListener('input', (event) => {
        const layer = activeLayer();
        if (!layer) return;
        layer[prop] = prop === 'size' ? Number(event.target.value) : event.target.value;
        get('size-label').textContent = layer.kind === 'text' ? `字号 · ${Math.round(layer.size)}` : `大小 · ${Math.round(layer.size)}%`;
        redraw();
    });
    get('layers').addEventListener('change', (event) => selectLayer(event.target.value));
    get('remove-layer').addEventListener('click', () => {
        draft.layers = draft.layers.filter(({ id }) => id !== selected);
        selected = '';
        setFrame();
        updateControls();
    });

    function point(event) {
        const rect = canvas.getBoundingClientRect();
        return { x: (event.clientX - rect.left) * canvas.width / rect.width,
            y: (event.clientY - rect.top) * canvas.height / rect.height };
    }
    canvas.addEventListener('pointerdown', (event) => {
        if (!ready || working || drag || !event.isPrimary || event.button !== 0) return;
        const { x, y } = point(event);
        const picked = hits.find(({ layer }) => layer.id === selected && layer.kind === 'image');
        const radius = handleRadius();
        const resize = picked && Math.abs(x - (picked.x + picked.width - radius / 2)) <= radius * .62
            && Math.abs(y - (picked.y + picked.height - radius / 2)) <= radius * .62;
        const hit = resize ? picked : [...hits].reverse().find((box) => x >= box.x - 7 && x <= box.x + box.width + 7
            && y >= box.y - 7 && y <= box.y + box.height + 7);
        selectLayer(hit?.layer.id ?? '');
        if (!hit) return;
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, layer: hit.layer, x, y, centerX: hit.layer.x, centerY: hit.layer.y,
            resize, width: hit.width, height: hit.height };
    });
    canvas.addEventListener('pointermove', (event) => {
        if (working || drag?.id !== event.pointerId) return;
        const { x, y } = point(event);
        if (drag.resize) {
            const pad = Math.min(canvas.width, canvas.height) * .035;
            const left = modelId === 'cloth' ? Math.max(pad, canvas.width * .13) : pad;
            const aspect = drag.width / drag.height;
            const delta = ((x - drag.x) + (y - drag.y) / aspect) / (1 + 1 / (aspect * aspect));
            const maxWidth = Math.min(canvas.width - left - pad, (canvas.height - 2 * pad) * aspect);
            drag.layer.size = within((drag.width + delta) / canvas.width * 100, 6, maxWidth / canvas.width * 100);
            get('size').value = String(Math.round(drag.layer.size));
            get('size-label').textContent = `大小 · ${Math.round(drag.layer.size)}%`;
        } else {
            drag.layer.x = drag.centerX + (x - drag.x) / canvas.width;
            drag.layer.y = drag.centerY + (y - drag.y) / canvas.height;
        }
        redraw();
    });
    for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        canvas.addEventListener(eventName, (event) => { if (event.pointerId === drag?.id) drag = null; });
    }
    canvas.addEventListener('keydown', (event) => {
        const layer = activeLayer();
        if (!layer || working) return;
        const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        const direction = directions[event.key];
        if (!direction) return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.shiftKey ? .035 : .009;
        layer.x += direction[0] * step;
        layer.y += direction[1] * step;
        redraw();
    });

    get('apply').addEventListener('click', () => {
        void task(async () => {
            if (!current()) throw new Error('这本书已不在当前书架，请重新打开编辑器。');
            const used = new Set(draft.layers.map((layer) => layer.asset || layer.font).filter((id) => assets.has(id)));
            const project = { ...draft, modelId, assets: [...used].map((id) => assets.get(id)) };
            redraw(false);
            let preview;
            try {
                preview = draft.background || draft.layers.some((layer) => layer.kind === 'image' || layer.text.trim())
                    ? await canvasBlob(canvas) : null;
            } finally { if (current()) redraw(); }
            if (!current()) return;
            await library.save(name, project, preview);
            if (!current()) return;
            dismiss();
            apply();
        }, '正在保存并应用…');
    });

    setFrame();
    void task(async () => {
        if (!ctx) throw new Error('此浏览器无法创建封面画布。');
        const [stored, catalog] = await Promise.all([library.project(name), library.assets()]);
        if (!current()) return;
        if (stored) draft = { background: stored.background, layers: stored.layers };
        else if (oldCover) draft.background = { id: 'old-cover', name: '原先设置的封面', source: oldCover };
        assets = new Map([...(stored?.assets ?? []), ...catalog].map((asset) => [asset.id, asset]));
        await Promise.all([ensureImage(draft.background), ...draft.layers.map((layer) => (
            layer.kind === 'image' ? ensureImage(assets.get(layer.asset)) : ensureFont(layer.font)
        ))]);
        if (!current()) return;
        updateAssets();
        updateControls();
        setFrame();
        ready = true;
    }, '正在打开本地封面库…');
}
