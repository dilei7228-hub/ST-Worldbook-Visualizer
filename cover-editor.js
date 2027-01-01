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

/* ---------- 封面字体库（内置中文字体 + Fontsource 英文） ---------- */

// 中文字体库：jaywcjlove/free-font（免费商用字体合集，GitHub 托管，经 jsDelivr 直链下载）。
// 紧凑格式：[名称, 路径, 类型, 授权, 字节数]
const CN_FONT_DATA = [["851电机文字体","fonts/其他字体/851电机文字体.ttf","艺术体","",1407252],["Aa剑豪体","fonts/其他字体/Aa剑豪体.ttf","艺术体","",5512208],["Charlie手寫體","fonts/其他字体/Charlie手寫體.ttf","手绘体","MIT",1709580],["Leefont蒙黑体","fonts/其他字体/Leefont蒙黑体.ttf","黑体","",4820272],["PF频凡胡涂体","fonts/其他字体/PF频凡胡涂体.ttf","艺术体","",5231164],["万事全兴体","fonts/其他字体/万事全兴体.ttf","宋体","",1988092],["中文像素字体-圆点","fonts/中文像素字体/中文像素字体-圆点.otf","艺术体","",6927764],["中文像素字体-方点","fonts/中文像素字体/中文像素字体-方点.otf","艺术体","",9465956],["中文像素字体-钻石点","fonts/中文像素字体/中文像素字体-钻石点.otf","艺术体","",8042216],["临海隶书","fonts/其他字体/临海隶书.ttf","艺术体","",2783512],["九成宫欧楷","fonts/九成宫欧楷/九成宫欧楷_Text.ttf","楷体","DL",8860996],["九成宫欧楷_MingBold","fonts/九成宫欧楷/九成宫欧楷_MingBold.ttf","楷体","DL",8728568],["九成宫欧楷_SongLean","fonts/九成宫欧楷/九成宫欧楷_SongLean.ttf","楷体","DL",9589116],["也字工厂小石头","fonts/其他字体/也字工厂小石头.ttf","艺术体","",3809332],["乡立方黑体","fonts/其他字体/乡立方黑体.ttf","黑体","",1114924],["云峰寒蝉体","fonts/云峰字库/云峰寒蝉体.ttf","手绘体","",4571092],["云峰游戏标题简体","fonts/云峰字库/云峰游戏标题简体.ttf","手绘体","",15561024],["云峰静龙行书","fonts/云峰字库/云峰静龙行书.ttf","宋体","",4346516],["云峰飞云体","fonts/云峰字库/云峰飞云体.ttf","艺术体","",7928516],["人偶仿宋","fonts/其他字体/人偶仿宋.ttf","艺术体","OFL-1.1",4707760],["今年也要加油鸭","fonts/其他字体/今年也要加油鸭.ttf","手绘体","",7427360],["仓耳与墨W01","fonts/仓耳字体/仓耳与墨W01.ttf","","",1682176],["仓耳与墨W02","fonts/仓耳字体/仓耳与墨W02.ttf","","",1691332],["仓耳与墨W03","fonts/仓耳字体/仓耳与墨W03.ttf","","",1689552],["仓耳与墨W04","fonts/仓耳字体/仓耳与墨W04.ttf","","",1689216],["仓耳与墨W05","fonts/仓耳字体/仓耳与墨W05.ttf","","",1680484],["仓耳周珂正大榜书","fonts/仓耳字体/仓耳周珂正大榜书.ttf","","",17106168],["仓耳小丸子","fonts/仓耳字体/仓耳小丸子.ttf","","",1261164],["仓耳渔阳体W01","fonts/仓耳字体/仓耳渔阳体W01.ttf","","",1566928],["仓耳渔阳体W02","fonts/仓耳字体/仓耳渔阳体W02.ttf","","",1584316],["仓耳渔阳体W03","fonts/仓耳字体/仓耳渔阳体W03.ttf","","",1562900],["仓耳渔阳体W04","fonts/仓耳字体/仓耳渔阳体W04.ttf","","",1557116],["仓耳渔阳体W05","fonts/仓耳字体/仓耳渔阳体W05.ttf","","",1552168],["仓耳舒圆体W01","fonts/仓耳字体/仓耳舒圆体W01.ttf","","",3593260],["仓耳舒圆体W02","fonts/仓耳字体/仓耳舒圆体W02.ttf","","",3875484],["仓耳舒圆体W03","fonts/仓耳字体/仓耳舒圆体W03.ttf","","",3886748],["仓耳舒圆体W04","fonts/仓耳字体/仓耳舒圆体W04.ttf","","",3775372],["仓耳舒圆体W05","fonts/仓耳字体/仓耳舒圆体W05.ttf","","",3597048],["仓耳非白W01","fonts/仓耳字体/仓耳非白W01.ttf","","",1684616],["仓耳非白W02","fonts/仓耳字体/仓耳非白W02.ttf","","",1679316],["仓耳非白W03","fonts/仓耳字体/仓耳非白W03.ttf","","",1672076],["仓耳非白W04","fonts/仓耳字体/仓耳非白W04.ttf","","",1665880],["仓耳非白W05","fonts/仓耳字体/仓耳非白W05.ttf","","",1663544],["仓迹高德国妙黑","fonts/其他字体/仓迹高德国妙黑.otf","黑体","",3848156],["优设标题黑","fonts/其他字体/优设标题黑.ttf","黑体","",1414784],["优设鲨鱼菲特健康体","fonts/其他字体/优设鲨鱼菲特健康体.ttf","","",3283520],["伴旅圓體","fonts/其他字体/伴旅圓體.ttf","艺术体","OFL-1.1",6399824],["何某手寫體","fonts/何某手寫體/何某手寫體-Regular.ttf","手绘体","OFL-1.1",17799696],["余繁丹青宋","fonts/余繁新语体/余繁丹青宋.otf","宋体","OFL-1.1",13248196],["余繁新语体","fonts/余繁新语体/余繁新语体-Regular.ttf","艺术体","MIT",2306268],["余繁真素体","fonts/余繁新语体/余繁真素体.otf","","MIT",3526224],["余繁细柳体","fonts/余繁新语体/余繁细柳体.otf","艺术体","OFL-1.1",4759420],["俐方體11號","fonts/其他字体/俐方體11號.ttf","艺术体","OFL-1.1",2763976],["內海字體-Regular-Lite","fonts/內海字體/內海字體-Regular-Lite.ttf","手绘体","OFL-1.1",4664452],["全字庫說文解字","fonts/全字库系列/全字庫說文解字.ttf","","",10381759],["八丁饰尾体","fonts/其他字体/八丁饰尾体.ttf","艺术体","OFL-1.1",4326816],["刘欢卡通手书","fonts/其他字体/刘欢卡通手书.ttf","手绘体","",6361628],["创客贴金刚体3.0","fonts/其他字体/创客贴金刚体3.0.ttf","艺术体","",1295180],["初夏明朝體","fonts/初夏明朝體/初夏明朝體-ExtraLight.ttf","宋体","OFL-1.1",17352992],["初夏明朝體-Screen","fonts/初夏明朝體/初夏明朝體-Screen.ttf","宋体","OFL-1.1",19245616],["刻石录鋼筆鶴體","fonts/刻石录系列/刻石录鋼筆鶴體.ttf","手绘体","",13085420],["刻石录顏體","fonts/刻石录系列/刻石录顏體.ttf","艺术体","",8953760],["加粉圓","fonts/其他字体/加粉圓.ttf","","OFL-1.1",4573152],["包图小白体","fonts/其他字体/包图小白体.ttf","艺术体","",6227568],["千图小兔体","fonts/其他字体/千图小兔体.ttf","艺术体","",5507100],["卓健橄榄简体","fonts/其他字体/卓健橄榄简体.ttf","艺术体","",3836264],["单色立直麻将字体","fonts/其他字体/麻将字体/单色立直麻将字体.otf","艺术体","OFL-1.1",172608],["南翔小龙棒棒体-四线三格体","fonts/english/南翔小龙棒棒体/南翔小龙棒棒体-四线三格体.ttf","","",53344],["南翔小龙棒棒体-四线三格步骤体","fonts/english/南翔小龙棒棒体/南翔小龙棒棒体-四线三格步骤体.ttf","","",214608],["南翔小龙棒棒体-常规体","fonts/english/南翔小龙棒棒体/南翔小龙棒棒体-常规体.ttf","","",39060],["南翔小龙棒棒体-步骤体","fonts/english/南翔小龙棒棒体/南翔小龙棒棒体-步骤体.ttf","","",200052],["叛逆明朝","fonts/其他字体/叛逆明朝.ttf","宋体","",1253556],["可爱少女体","fonts/其他字体/可爱少女体.otf","艺术体","",2552484],["和田研中丸","fonts/其他字体/和田研字体/和田研中丸.ttf","艺术体","",10842508],["和田研中丸P","fonts/其他字体/和田研字体/和田研中丸P.ttf","","",10843868],["和田研细丸","fonts/其他字体/和田研字体/和田研细丸.ttf","","",9011356],["和田研细丸P","fonts/其他字体/和田研字体/和田研细丸P.ttf","","",9011132],["品如手写体","fonts/其他字体/品如手写体.ttf","手绘体","",6044336],["嗷呜碎瘾黑","fonts/其他字体/嗷呜碎瘾黑.otf","黑体","SIL OFL 1.1",5940000],["壹城劳拉手写体","fonts/其他字体/壹城劳拉手写体.otf","手绘体","",17059692],["夏蝉圆体","fonts/其他字体/夏蝉圆体.ttf","","OFL-1.1",3776560],["多彩立直麻将字体","fonts/其他字体/麻将字体/多彩立直麻将字体.otf","艺术体","OFL-1.1",340280],["天王星像素","fonts/其他字体/天王星像素.ttf","艺术体","GPL-3.0",1344764],["她屿山海","fonts/云峰字库/她屿山海.ttf","手绘体","",3791564],["字体传奇雪家黑","fonts/其他字体/字体传奇雪家黑.ttf","黑体","",17729856],["字体视界法棍体","fonts/其他字体/字体视界法棍体.ttf","艺术体","",2885140],["字体视界法棍体拼音版","fonts/其他字体/字体视界法棍体拼音版.ttf","艺术体","",7440504],["字制区喜脉喜欢体","fonts/其他字体/字制区喜脉喜欢体.ttf","手绘体","",9487176],["字嶼雲遊手書","fonts/字嶼/字嶼雲遊手書.ttf","手绘体","",18642156],["字帮玩酷体","fonts/其他字体/字帮玩酷体.ttf","艺术体","",17965260],["字由芳华体","fonts/其他字体/字由芳华体.ttf","艺术体","",1681300],["宅在家麦克笔","fonts/其他字体/宅在家麦克笔.ttf","艺术体","",17093408],["宇文天穹","fonts/其他字体/宇文天穹.ttf","艺术体","OFL-1.1",4754136],["宝宝字帖拼音常规","fonts/english/宝宝字帖拼音字体/宝宝字帖拼音常规.ttf","","OFL-1.1",20748],["宝宝字帖拼音笔顺体","fonts/english/宝宝字帖拼音字体/宝宝字帖拼音笔顺体.ttf","","OFL-1.1",79852],["宝宝字帖拼音音标","fonts/english/宝宝字帖拼音字体/宝宝字帖拼音音标.ttf","","OFL-1.1",21144],["宣和瘦金","fonts/宣和瘦金/宣和瘦金-Regular.ttf","宋体","DL",20898960],["寒蝉书体·龙藏楷书","fonts/寒蝉字型/寒蝉书体·龙藏楷书_Medium.otf","手绘体","",3667404],["寒蝉书体·龙藏楷书_ExtraBold","fonts/寒蝉字型/寒蝉书体·龙藏楷书_ExtraBold.otf","手绘体","",4211244],["寒蝉团圆体_Round","fonts/寒蝉字型/寒蝉团圆体_Round.otf","","OFL-1.1",2807976],["寒蝉团圆体_Sans","fonts/寒蝉字型/寒蝉团圆体_Sans.otf","","OFL-1.1",2191796],["寒蝉圆体","fonts/寒蝉字型/寒蝉圆体.ttf","","OFL-1.1",6205268],["寒蝉圆体Bold","fonts/寒蝉字型/寒蝉圆体Bold.ttf","","OFL-1.1",7004128],["寒蝉手拙体","fonts/其他字体/寒蝉手拙体.ttf","手绘体","",13124268],["寒蝉无机体","fonts/寒蝉字型/寒蝉无机体.otf","艺术体","OFL-1.1",9235360],["寒蝉无机体_CompactMedium","fonts/寒蝉字型/寒蝉无机体_CompactMedium.otf","艺术体","OFL-1.1",9916144],["寒蝉无机体_CompactRegular","fonts/寒蝉字型/寒蝉无机体_CompactRegular.otf","艺术体","OFL-1.1",9369036],["寒蝉无机体_WideMedium","fonts/寒蝉字型/寒蝉无机体_WideMedium.otf","艺术体","OFL-1.1",9620052],["寒蝉无机体_WideRegular","fonts/寒蝉字型/寒蝉无机体_WideRegular.otf","艺术体","OFL-1.1",9397684],["寒蝉有机","fonts/寒蝉字型/寒蝉有机.otf","艺术体","OFL-1.1",9107896],["寒蝉点阵体SE_16px","fonts/寒蝉字型/寒蝉点阵体SE_16px.ttf","","",496996],["寒蝉点阵体SE_7px","fonts/寒蝉字型/寒蝉点阵体SE_7px.ttf","","",78360],["寒蝉点阵体_16px","fonts/寒蝉字型/寒蝉点阵体_16px.ttf","","",12636508],["寒蝉点阵体_7px","fonts/寒蝉字型/寒蝉点阵体_7px.ttf","","",2023832],["寒蝉锦书宋GB","fonts/寒蝉字型/寒蝉锦书宋/寒蝉锦书宋GB_Heavy.otf","宋体","OFL-1.1",15342340],["寒蝉锦书宋GB_CompactBold","fonts/寒蝉字型/寒蝉锦书宋/寒蝉锦书宋GB_CompactBold.otf","宋体","OFL-1.1",15643928],["寒蝉锦书宋GB_CompactLight","fonts/寒蝉字型/寒蝉锦书宋/寒蝉锦书宋GB_CompactLight.otf","宋体","OFL-1.1",16076304],["寒蝉锦书宋GB_CompactRegular","fonts/寒蝉字型/寒蝉锦书宋/寒蝉锦书宋GB_CompactRegular.otf","宋体","OFL-1.1",15830868],["寒蝉锦书宋GB_TextMedium","fonts/寒蝉字型/寒蝉锦书宋/寒蝉锦书宋GB_TextMedium.otf","宋体","OFL-1.1",15901176],["寒蝉锦书宋GB_TextRegular","fonts/寒蝉字型/寒蝉锦书宋/寒蝉锦书宋GB_TextRegular.otf","宋体","OFL-1.1",16349540],["寒蝉锦书宋GB_WideBold","fonts/寒蝉字型/寒蝉锦书宋/寒蝉锦书宋GB_WideBold.otf","宋体","OFL-1.1",15931456],["寒蝉锦书宋GB_WideRegular","fonts/寒蝉字型/寒蝉锦书宋/寒蝉锦书宋GB_WideRegular.otf","宋体","OFL-1.1",16477056],["小米MiSans","fonts/小米/小米MiSans-Heavy.ttf","黑体","",7932928],["小米MiSans-Demibold","fonts/小米/小米MiSans-Demibold.ttf","黑体","",8015328],["峰广明锐体","fonts/其他字体/峰广明锐体.ttf","艺术体","",903716],["庞门正道标题体","fonts/庞门正道字体系列/庞门正道标题体.ttf","艺术体","",3066528],["庞门正道粗书体","fonts/庞门正道字体系列/庞门正道粗书体.ttf","手绘体","",11094836],["庞门正道轻松体","fonts/庞门正道字体系列/庞门正道轻松体.otf","艺术体","",3264592],["得意黑","fonts/其他字体/得意黑.ttf","黑体","OFL-1.1",2629764],["快看世界体","fonts/其他字体/快看世界体.ttf","艺术体","",1784340],["思源宋体","fonts/思源字体系列/思源宋体/思源宋体-ExtraLight.ttf","宋体","",14436764],["思源柔黑","fonts/思源字体系列/思源柔黑/思源柔黑-ExtraLight.ttf","黑体","",10006912],["思源柔黑-Monospace","fonts/思源字体系列/思源柔黑/思源柔黑-Monospace-ExtraLight.ttf","黑体","",10000200],["思源柔黑-P","fonts/思源字体系列/思源柔黑/思源柔黑-P-ExtraLight.ttf","黑体","",10157048],["思源真黑","fonts/思源字体系列/思源真黑/思源真黑-Medium.ttf","黑体","",4959932],["思源真黑-Monospace","fonts/思源字体系列/思源真黑/思源真黑-Monospace-Medium.ttf","黑体","",4954776],["思源真黑-P","fonts/思源字体系列/思源真黑/思源真黑-P-Medium.ttf","黑体","",5042148],["思源黑体","fonts/思源字体系列/思源黑体/思源黑体-ExtraLight.otf","黑体","",7704352],["悠哉字体","fonts/悠哉字体/悠哉字体-Light.ttf","艺术体","OFL-1.1",12733936],["手书体","fonts/其他字体/手书体.ttf","手绘体","",9022620],["手寫體","fonts/其他字体/手寫體.ttf","手绘体","OFL-1.1",4368428],["托加里特体-Black-2","fonts/托加里特体/托加里特体-Black-2.otf","艺术体","",3363576],["托加里特体-Bold-2","fonts/托加里特体/托加里特体-Bold-2.otf","艺术体","",3453188],["托加里特体-Heavy-2","fonts/托加里特体/托加里特体-Heavy-2.otf","艺术体","",3515676],["托加里特体-Light-2","fonts/托加里特体/托加里特体-Light-2.otf","艺术体","",3062908],["托加里特体-Medium-2","fonts/托加里特体/托加里特体-Medium-2.otf","艺术体","",3288608],["托加里特体-Regular-2","fonts/托加里特体/托加里特体-Regular-2.otf","艺术体","",3237232],["托加里特体-Thin-2","fonts/托加里特体/托加里特体-Thin-2.otf","艺术体","",2546236],["抖音美好体","fonts/其他字体/抖音美好体.ttf","","",1919404],["拼音鼎楷","fonts/拼音鼎楷/拼音鼎楷.ttf","","",16067056],["拼音鼎楷W","fonts/拼音鼎楷/拼音鼎楷W.ttf","","",16066532],["摄图摩登小方体","fonts/其他字体/摄图摩登小方体.ttf","艺术体","",1589532],["摇滚乐 One","fonts/其他字体/摇滚乐 One.ttf","艺术体","OFL-1.1",2682824],["文心喜乐体","fonts/其他字体/文心喜乐体.ttf","手绘体","",8765204],["文泉驿微米黑","fonts/文泉驿系列/文泉驿微米黑.ttc","黑体","",5177387],["文泉驿正黑","fonts/文泉驿系列/文泉驿正黑.ttc","黑体","",16791251],["文津宋体P3","fonts/文津宋体/文津宋体P3.ttf","宋体","OFL-1.1",4036976],["斗鱼追光体","fonts/其他字体/斗鱼追光体.otf","","",4986500],["新叶念体","fonts/其他字体/新叶念体.otf","手绘体","",3689444],["方正书宋简体","fonts/方正字体系列/方正书宋简体.ttf","宋体","",3081292],["方正仿宋简体","fonts/方正字体系列/方正仿宋简体.ttf","宋体","",3724408],["方正黑体简体","fonts/方正字体系列/方正黑体简体.ttf","黑体","",3190376],["方舟像素字体-10px-比例","fonts/方舟像素字体/方舟像素字体-10px-比例.ttf","艺术体","OFL-1.1",386144],["方舟像素字体-10px-等宽","fonts/方舟像素字体/方舟像素字体-10px-等宽.ttf","艺术体","OFL-1.1",371664],["方舟像素字体-12px-比例","fonts/方舟像素字体/方舟像素字体-12px-比例.ttf","艺术体","OFL-1.1",3648884],["方舟像素字体-12px-等宽","fonts/方舟像素字体/方舟像素字体-12px-等宽.ttf","艺术体","OFL-1.1",3643796],["方舟像素字体-16px-比例","fonts/方舟像素字体/方舟像素字体-16px-比例.ttf","艺术体","OFL-1.1",341028],["方舟像素字体-16px-等宽","fonts/方舟像素字体/方舟像素字体-16px-等宽.ttf","艺术体","OFL-1.1",339440],["无界黑","fonts/无界黑/无界黑.ttf","黑体","OFL-1.1",4260296],["无界黑SC","fonts/无界黑/无界黑SC.ttf","黑体","OFL-1.1",2836736],["明达明达无锋体","fonts/其他字体/明达明达无锋体.ttf","艺术体","",4414440],["月星楷","fonts/月星楷/月星楷-Regular.ttf","楷体","OFL-1.1",16885132],["月星楷HW","fonts/月星楷/月星楷HW-Regular.ttf","楷体","OFL-1.1",16878472],["月星楷T","fonts/月星楷/月星楷T-Regular.ttf","楷体","OFL-1.1",16932064],["月星楷THW","fonts/月星楷/月星楷THW-Regular.ttf","楷体","OFL-1.1",16925412],["朱雀仿宋","fonts/其他字体/朱雀仿宋.ttf","宋体","OFL-1.1",4817412],["权衡度量体","fonts/其他字体/权衡度量体.ttf","艺术体","MIT",8677980],["杨任东竹石体","fonts/其他字体/杨任东竹石体/杨任东竹石体-Bold.ttf","艺术体","",3953912],["标小智无界黑","fonts/其他字体/标小智无界黑.ttf","黑体","OFL-1.1",2017472],["标小智龙珠体","fonts/其他字体/标小智龙珠体.ttf","艺术体","",3709528],["栗壳坚坚体","fonts/栗壳字库/栗壳坚坚体.ttf","手绘体","",6274996],["正格点黑","fonts/其他字体/正格点黑.ttf","艺术体","OFL-1.1",3882304],["正風毛筆字體","fonts/正風毛筆字體/正風毛筆字體-Regular.ttf","手绘体","",17922528],["汇文仿宋","fonts/其他字体/汇文仿宋.ttf","宋体","",15875428],["江西拙楷","fonts/其他字体/江西拙楷.ttf","楷体","",9917076],["沐瑶软笔手写体","fonts/沐瑶字体系列/沐瑶软笔手写体.ttf","手绘体","",4673412],["沐瑶随心手写体","fonts/沐瑶字体系列/沐瑶随心手写体.ttf","手绘体","",3505188],["润植家刻本简体","fonts/其他字体/润植家刻本简体.ttf","宋体","",1373756],["润植家康熙字典美化体","fonts/润植家康熙字典美化体/润植家康熙字典美化体.ttf","","",6244476],["清松手寫體1：圓潤","fonts/清松手寫體/清松手寫體1：圓潤.ttf","手绘体","OFL-1.1",8921060],["清松手寫體2：秀氣","fonts/清松手寫體/清松手寫體2：秀氣.ttf","手绘体","OFL-1.1",5378712],["清松手寫體3：呆萌","fonts/清松手寫體/清松手寫體3：呆萌.ttf","手绘体","OFL-1.1",6089404],["清松手寫體4：POP","fonts/清松手寫體/清松手寫體4：POP.ttf","手绘体","OFL-1.1",4137276],["清松手寫體5：行楷","fonts/清松手寫體/清松手寫體5：行楷.ttf","手绘体","OFL-1.1",5923696],["清松手寫體6：Q萌","fonts/清松手寫體/清松手寫體6：Q萌.ttf","手绘体","OFL-1.1",7462032],["清松手寫體7：飄逸","fonts/清松手寫體/清松手寫體7：飄逸.ttf","手绘体","OFL-1.1",9254640],["清松手寫體8：隨性","fonts/清松手寫體/清松手寫體8：隨性.ttf","手绘体","OFL-1.1",8030664],["游趣体","fonts/其他字体/游趣体.ttf","艺术体","OFL-1.1",2340552],["源音黑體","fonts/源音黑體/源音黑體-Regular.otf","黑体","OFL-1.1",17699332],["滑油字SC","fonts/滑油字/滑油字SC-Regular.otf","艺术体","OFL-1.1",5445500],["演示佛系体","fonts/其他字体/演示佛系体.ttf","手绘体","",15172184],["演示夏行楷","fonts/其他字体/演示夏行楷.ttf","楷体","",10073644],["演示悠然小楷","fonts/其他字体/演示悠然小楷.ttf","楷体","",12639808],["演示春风楷","fonts/其他字体/演示春风楷.ttf","楷体","",9673860],["演示秋鸿楷","fonts/其他字体/演示秋鸿楷.ttf","楷体","",14923712],["澳声通拼音文楷","fonts/澳声通拼音文楷/澳声通拼音文楷-Regular.ttf","","OFL-1.1",20028708],["瀞之库格尔黑体Sans","fonts/瀞之库格尔黑体/瀞之库格尔黑体Sans.otf","黑体","OFL-1.1",4121792],["瀞之库格尔黑体Serif","fonts/瀞之库格尔黑体/瀞之库格尔黑体Serif.otf","黑体","OFL-1.1",5903412],["煮豆黑体","fonts/煮豆黑体/煮豆黑体-Heavy.ttf","黑体","OFL-1.1",30832],["爪迹等宽","fonts/其他字体/爪迹等宽.ttf","手绘体","MIT",15361140],["猫啃什锦黑","fonts/猫啃什锦黑/猫啃什锦黑.ttf","黑体","OFL-1.1",12302296],["猫啃什锦黑-Lite","fonts/猫啃什锦黑/猫啃什锦黑-Lite.ttf","黑体","OFL-1.1",5992184],["獅尾半月字體sc","fonts/獅尾半月字體/獅尾半月字體sc-Regular.ttf","艺术体","OFL-1.1",13712680],["獅尾半月字體sc-DemiLight","fonts/獅尾半月字體/獅尾半月字體sc-DemiLight.ttf","艺术体","OFL-1.1",13741804],["玄冬楷书","fonts/其他字体/玄冬楷书.ttf","楷体","OFL-1.1",5897824],["王强书法体","fonts/其他字体/王强书法体.ttf","手绘体","",4002708],["班马字类","fonts/其他字体/班马字类.ttf","艺术体","",2719964],["瑞美加张清平硬笔楷书","fonts/其他字体/瑞美加张清平硬笔楷书.ttf","楷体","",8757940],["白无常可可体","fonts/其他字体/白无常可可体.ttf","","",3950832],["白路俏丽手写体","fonts/其他字体/白路字库/白路俏丽手写体.ttf","手绘体","",4478544],["白路彤彤手写体","fonts/其他字体/白路彤彤手写体.ttf","手绘体","",3577220],["白路棒棒手写体","fonts/其他字体/白路字库/白路棒棒手写体.ttf","手绘体","",5807028],["目哉像素flat","fonts/目哉像素/目哉像素flat.ttf","艺术体","OFL-1.1",2280296],["目哉像素orig","fonts/目哉像素/目哉像素orig.ttf","艺术体","OFL-1.1",2280312],["秋叶圆体-16","fonts/其他字体/秋叶圆体-16.ttf","艺术体","OFL-1.1",4329132],["秋水書体","fonts/秋水書体/秋水書体.ttf","楷体","OFL-1.1",19165712],["秋水書体.Bright","fonts/秋水書体/秋水書体.Bright.ttf","楷体","OFL-1.1",16956564],["秋空黑體","fonts/秋空黑體/秋空黑體-M-ExtraLight.otf","黑体","OFL-1.1",10993836],["站酷小薇LOGO体","fonts/站酷字体系列/站酷小薇LOGO体.otf","艺术体","",4062520],["站酷庆科黄油体","fonts/站酷字体系列/站酷庆科黄油体.ttf","艺术体","",9745240],["站酷快乐体","fonts/站酷字体系列/站酷快乐体.ttf","艺术体","",1669784],["站酷文艺体","fonts/站酷字体系列/站酷文艺体.ttf","艺术体","",3973176],["站酷酷黑体","fonts/站酷字体系列/站酷酷黑体.ttf","黑体","",2144072],["站酷高端黑","fonts/站酷字体系列/站酷高端黑.ttf","黑体","",3952284],["簡語生活體","fonts/其他字体/簡語生活體.ttf","艺术体","OFL-1.1",9231400],["粉圓","fonts/其他字体/粉圓.ttf","艺术体","OFL-1.1",4688264],["精品点阵体","fonts/精品点阵体/精品点阵体.ttf","艺术体","OFL-1.1",2132504],["精品点阵体_3D","fonts/精品点阵体/精品点阵体_3D.ttf","艺术体","OFL-1.1",2234716],["精品点阵体_Blur","fonts/精品点阵体/精品点阵体_Blur.ttf","艺术体","OFL-1.1",8271120],["精品点阵体_Bold_加１格字間","fonts/精品点阵体/精品点阵体_Bold_加１格字間.ttf","艺术体","OFL-1.1",2108004],["精品点阵体_Circle_Dot","fonts/精品点阵体/精品点阵体_Circle_Dot.ttf","艺术体","OFL-1.1",5790936],["精品点阵体_Gradient","fonts/精品点阵体/精品点阵体_Gradient.ttf","艺术体","OFL-1.1",5749584],["精品点阵体_Square_Dot","fonts/精品点阵体/精品点阵体_Square_Dot.ttf","艺术体","OFL-1.1",3651316],["精品點陣體","fonts/精品點陣體/精品點陣體.ttf","艺术体","OFL-1.1",2132504],["精品點陣體-Blur","fonts/精品點陣體/精品點陣體-Blur.ttf","艺术体","OFL-1.1",8271120],["精品點陣體-Bold_1.9","fonts/精品點陣體/精品點陣體-Bold_1.9.ttf","艺术体","OFL-1.1",2108004],["精品點陣體_3D","fonts/精品點陣體/精品點陣體_3D.ttf","艺术体","OFL-1.1",2234716],["精品點陣體_Circle_Dot","fonts/精品點陣體/精品點陣體_Circle_Dot.ttf","艺术体","OFL-1.1",5790936],["精品點陣體_Gradient","fonts/精品點陣體/精品點陣體_Gradient.ttf","艺术体","OFL-1.1",5749584],["精品點陣體_Square_Dot","fonts/精品點陣體/精品點陣體_Square_Dot.ttf","艺术体","OFL-1.1",3651316],["素材集市康康体","fonts/其他字体/素材集市康康体.ttf","艺术体","",1021076],["纳米扁界黑","fonts/纳米字库/纳米扁界黑.ttf","黑体","OFL-1.1",4223948],["纳米民文仿宋","fonts/纳米字库/纳米民文仿宋.ttf","宋体","OFL-1.1",10498636],["纳米点墙宋","fonts/纳米字库/纳米点墙宋.ttf","宋体","",12474888],["缝合像素简体-10px-比例","fonts/缝合像素字体/缝合像素简体-10px-比例.ttf","艺术体","OFL-1.1",3754724],["缝合像素简体-10px-等宽","fonts/缝合像素字体/缝合像素简体-10px-等宽.ttf","艺术体","OFL-1.1",3740232],["缝合像素简体-12px-比例","fonts/缝合像素字体/缝合像素简体-12px-比例.ttf","艺术体","OFL-1.1",5913260],["缝合像素简体-12px-等宽","fonts/缝合像素字体/缝合像素简体-12px-等宽.ttf","艺术体","OFL-1.1",5907876],["缝合像素简体-8px-比例","fonts/缝合像素字体/缝合像素简体-8px-比例.ttf","艺术体","OFL-1.1",2627056],["缝合像素简体-8px-等宽","fonts/缝合像素字体/缝合像素简体-8px-等宽.ttf","艺术体","OFL-1.1",2626496],["缝合楷-台湾字形优先","fonts/缝合楷/缝合楷-台湾字形优先.ttf","楷体","OFL-1.1",13448302],["缝合楷-日本字形优先","fonts/缝合楷/缝合楷-日本字形优先.ttf","楷体","OFL-1.1",15261552],["美績点陣體","fonts/美績点陣體/美績点陣體.ttf","艺术体","OFL-1.1",2527964],["美績点陣體Mincho","fonts/美績点陣體/美績点陣體Mincho.ttf","艺术体","OFL-1.1",2531336],["联盟起艺卢帅正锐黑体","fonts/其他字体/联盟起艺卢帅正锐黑体.ttf","黑体","",1387436],["胡晓波男神体","fonts/胡晓波字体系列/胡晓波男神体.otf","艺术体","",4068976],["胡晓波真帅体","fonts/胡晓波字体系列/胡晓波真帅体.otf","艺术体","",3244096],["胡晓波骚包体","fonts/胡晓波字体系列/胡晓波骚包体.otf","艺术体","",7465512],["芫茜雅楷","fonts/芫茜雅楷/芫茜雅楷-Light.ttf","","OFL-1.1",10956868],["芫荽","fonts/ButKo/芫荽.ttf","楷体","OFL-1.1",9447424],["花馆宋体","fonts/其他字体/花馆宋体.ttf","宋体","OFL-1.1",122412],["苏轼行书","fonts/苏轼行书/苏轼行书-Regular.ttf","楷体","DL",16502296],["英椎楷书","fonts/其他字体/英椎楷书.ttf","楷体","",9412156],["荆南波波黑","fonts/荆南字坊/荆南波波黑.ttf","黑体","OFL-1.1",5387872],["荆南缘默体","fonts/荆南字坊/荆南缘默体.ttf","艺术体","OFL-1.1",3115376],["荆南麦圆体","fonts/荆南字坊/荆南麦圆体.ttf","艺术体","OFL-1.1",7996068],["荷塘月色手写体+Regular","fonts/其他字体/荷塘月色手写体+Regular.ttf","手绘体","",7182636],["莫大毛筆字體","fonts/莫大毛筆字體/莫大毛筆字體-Regular.ttf","手绘体","OFL-1.1",14232448],["莲生灵光体","fonts/其他字体/莲生灵光体.ttf","艺术体","APL",8576476],["萌神拼音-HanSerif","fonts/萌神/萌神拼音-HanSerif.ttf","艺术体","OFL-1.1",17191712],["萌神拼音手写体","fonts/萌神/萌神拼音手写体.ttf","手绘体","OFL-1.1",19655536],["袖珍像素体","fonts/其他字体/袖珍像素体.ttf","艺术体","OFL-1.1",1885064],["装甲明朝体","fonts/其他字体/装甲明朝体.ttf","宋体","",9815820],["諧靈附體","fonts/諧靈附體/諧靈附體-ExtraLight.otf","楷体","OFL-1.1",11697920],["计划楷A-SC","fonts/计划楷/计划楷A-SC.ttf","楷体","OFL-1.1",1091276],["计划楷B-SC","fonts/计划楷/计划楷B-SC.ttf","楷体","OFL-1.1",1296100],["计划楷G-SC","fonts/计划楷/计划楷G-SC.ttf","楷体","OFL-1.1",742772],["贤二体","fonts/其他字体/贤二体.ttf","","",11033656],["超级细","fonts/其他字体/超级细.ttf","","",2754732],["辰宇落雁體","fonts/辰宇落雁體/辰宇落雁體.ttf","手绘体","OFL-1.1",9522140],["辰宇落雁體-等宽","fonts/辰宇落雁體/辰宇落雁體-等宽.ttf","手绘体","OFL-1.1",4515324],["逐浪粗宋","fonts/逐浪字库/逐浪粗宋.ttf","宋体","",2176068],["逐浪萌芽字","fonts/逐浪字库/逐浪萌芽字.ttf","","OFL-1.1",2624088],["递归部首打包语言字体RRPL","fonts/其他字体/递归部首打包语言字体RRPL.ttf","艺术体","MIT",3264764],["重庆山城棒棒体","fonts/云峰字库/重庆山城棒棒体.ttf","手绘体","",5372632],["金山技术体","fonts/其他字体/金山技术体.ttf","","",3322488],["钉钉进步体","fonts/阿里巴巴/钉钉进步体-Regular.ttf","艺术体","",2129136],["钟齐志莽行书","fonts/其他字体/钟齐志莽行书.ttf","手绘体","",4063532],["钟齐流江毛草","fonts/其他字体/钟齐流江毛草.ttf","手绘体","OFL-1.1",4949476],["铁蒺藜体","fonts/其他字体/铁蒺藜体.ttf","艺术体","OFL-1.1",5801128],["锐字真言体","fonts/其他字体/锐字真言体.ttf","艺术体","",1433148],["长坂点宋-SC","fonts/长坂点宋/长坂点宋-SC.ttf","艺术体","OFL-1.1",4390276],["问藏书房","fonts/其他字体/问藏书房.ttf","艺术体","",2853872],["阿朱泡泡体","fonts/其他字体/阿朱泡泡体.ttf","艺术体","",3425484],["阿里妈妈东方大楷","fonts/阿里巴巴/阿里妈妈东方大楷.ttf","楷体","",5223260],["阿里妈妈刀隶体","fonts/阿里巴巴/阿里妈妈刀隶体.ttf","","",5131392],["阿里妈妈数黑体","fonts/阿里巴巴/阿里妈妈数黑体-Bold.ttf","黑体","",1360708],["阿里妈妈方圆体","fonts/阿里巴巴/阿里妈妈方圆体.ttf","","",7402152],["阿里妈妈灵动体","fonts/阿里巴巴/阿里妈妈灵动体.ttf","","",109316],["阿里巴巴普惠体","fonts/阿里巴巴普惠体/阿里巴巴普惠体-Heavy.ttf","","",2167400],["隨峰體","fonts/其他字体/隨峰體.ttf","手绘体","",10455396],["霞鶩緻宋-现代","fonts/霞鹜/宋体/霞鶩緻宋-现代.ttf","宋体","IPA-1.0",6631176],["霞鶩緻宋-经典","fonts/霞鹜/宋体/霞鶩緻宋-经典.ttf","宋体","IPA-1.0",6624842],["霞鹜尚智黑","fonts/霞鹜/黑体/霞鹜尚智黑.ttf","黑体","IPA-1.0",4995316],["霞鹜新晰黑","fonts/霞鹜/黑体/霞鹜新晰黑.ttf","黑体","IPA-1.0",5635356],["霞鹜漫黑","fonts/霞鹜/黑体/霞鹜漫黑.ttf","艺术体","OFL-1.1",2742208],["霞鹜臻楷","fonts/霞鹜臻楷/霞鹜臻楷.ttf","楷体","OFL-1.1",10847768],["霞鹜臻楷GB","fonts/霞鹜臻楷/霞鹜臻楷GB.ttf","楷体","OFL-1.1",10821548],["霞鹜铭心宋","fonts/霞鹜/宋体/霞鹜铭心宋.ttf","宋体","IPA-1.0",11106900],["霞鹜铭心宋-现代","fonts/霞鹜/宋体/霞鹜铭心宋-现代.ttf","宋体","IPA-1.0",9158656],["霞鹜铭心宋-经典","fonts/霞鹜/宋体/霞鹜铭心宋-经典.ttf","宋体","IPA-1.0",9208366],["靈飛清楷","fonts/靈飛清楷/靈飛清楷-Regular.ttf","楷体","DL",9982560],["青柳隶书","fonts/其他字体/青柳隶书.ttf","艺术体","",4412684],["青鹭明朝","fonts/其他字体/青鹭明朝.otf","宋体","OFL-1.1",1602580],["飞波正点体","fonts/其他字体/飞波正点体.ttf","艺术体","",15987736],["飞花宋体","fonts/其他字体/飞花宋体.ttf","宋体","",15298480],["館閣楷","fonts/其他字体/館閣楷/館閣楷-C-Regular.ttf","艺术体","MIT",15403220],["館閣楷-B-Real","fonts/其他字体/館閣楷/館閣楷-B-Real.ttf","艺术体","MIT",3768032],["館閣楷-C-Real","fonts/其他字体/館閣楷/館閣楷-C-Real.ttf","艺术体","MIT",4587376],["館閣楷-Real","fonts/其他字体/館閣楷/館閣楷-Real.ttf","艺术体","MIT",4545196],["香萃刻宋","fonts/香萃/香萃刻宋.ttf","宋体","OFL-1.1",20140076],["香萃打字机体","fonts/香萃/香萃打字机体 W35.ttf","艺术体","OFL-1.1",16054740],["香萃潮汐宋W15","fonts/香萃/香萃潮汐宋W15.ttf","宋体","OFL-1.1",5775976],["香萃潮汐宋W40","fonts/香萃/香萃潮汐宋W40.ttf","宋体","OFL-1.1",5896204],["香萃积雪宋","fonts/其他字体/香萃积雪宋.ttf","宋体","SIL OFL 1.1",14514268],["香萃自在舒畅黑","fonts/香萃/香萃自在舒畅黑.ttf","楷体","OFL-1.1",9809928],["香萃零度黑2.0","fonts/香萃/香萃零度黑2.0.ttf","黑体","OFL-1.1",6940636],["馬路口圓體-SC","fonts/馬路口圓體/馬路口圓體-SC.ttf","艺术体","OFL-1.1",16092116],["马善政毛笔楷书","fonts/其他字体/马善政毛笔楷书.ttf","楷体","",5867444],["鸿雷板书简体-测试版","fonts/其他字体/鸿雷板书简体-测试版.ttf","手绘体","",7893228],["鸿雷行书简体","fonts/其他字体/鸿雷行书简体.otf","艺术体","",9028112],["麦克笔手绘体","fonts/其他字体/麦克笔手绘体.ttf","艺术体","",8825304],["黄凯桦律师手写体","fonts/其他字体/黄凯桦律师手写体.ttf","手绘体","",5892264],["黑蔷薇灰姑娘体-赤薔薇","fonts/黑蔷薇灰姑娘体/黑蔷薇灰姑娘体-赤薔薇.ttf","艺术体","",2706580],["黑蔷薇灰姑娘体-黑薔薇","fonts/黑蔷薇灰姑娘体/黑蔷薇灰姑娘体-黑薔薇.ttf","艺术体","",2749708],["鼎猎西大体","fonts/其他字体/鼎猎西大体.ttf","艺术体","",4801184],["齊伋體","fonts/齊伋體/齊伋體.ttf","艺术体","OFL-1.1",11038112],["龙珠体","fonts/龙珠体/龙珠体-Regular.ttf","艺术体","OFL-1.1",3709528],["龙珠体ZHS","fonts/龙珠体/龙珠体ZHS-Regular.ttf","艺术体","OFL-1.1",2535952],["龚帆免费体","fonts/其他字体/龚帆免费体.ttf","手绘体","",10531516]];

const FONT_CAT_LABELS = {
    'sans-serif': '无衬线',
    'serif': '衬线',
    'display': '展示',
    'handwriting': '手写',
    'monospace': '等宽',
    'other': '其他',
    'icons': '图标',
    'songti': '宋体',
    'heiti': '黑体',
    'kaiti': '楷体',
    'shouxie': '手写',
    'yuan': '圆体',
    'pixel': '像素',
    'yishu': '艺术',
};
const FONT_FILTERS = [
    { key: 'all', label: '全部' },
    { key: 'downloaded', label: '已下载' },
    { key: 'songti', label: '宋体' },
    { key: 'heiti', label: '黑体' },
    { key: 'kaiti', label: '楷体' },
    { key: 'shouxie', label: '手写' },
    { key: 'yuan', label: '圆体' },
    { key: 'pixel', label: '像素' },
    { key: 'yishu', label: '艺术' },
    { key: 'english', label: '英文' },
];
const FONT_SKIP_DUP = {
    'noto-sans-sc': 1, 'noto-serif-sc': 1, 'zcool-kuaile': 1, 'zcool-qingke-huangyou': 1,
    'zcool-xiaowei': 1, 'ma-shan-zheng': 1, 'long-cang': 1, 'smiley-sans': 1,
    'tiejili-sc': 1, 'long-zhu-ti': 1, 'ark-pixel-12px-mono-zh-hans': 1,
    'ark-pixel-12px-prop-zh-hans': 1, 'chill-reunion': 1, 'chill-zhuo-kai': 1,
};
const FONT_ALIASES = {
    'noto-sans-sc': '思源黑体 黑体 简体',
    'noto-serif-sc': '思源宋体 宋体 简体',
    'zcool-kuaile': '站酷快乐体 快乐体',
    'zcool-qingke-huangyou': '站酷庆科黄油体 黄油体',
    'zcool-xiaowei': '站酷小薇 小薇',
    'ma-shan-zheng': '马善政 楷书 毛笔',
    'liu-jian-mao-cao': '刘建毛草 草书',
    'long-cang': '龙藏 行书',
    'zhi-mang-xing': '芝麻行 手写',
    'long-zhu-ti': '龙珠体',
    'xiaolai': '小赖 圆体',
    'xiaolai-mono': '小赖 等宽',
    'smiley-sans': '得意黑',
    'ibm-plex-sans-sc': 'IBM 中文',
    'tiejili-sc': '铁蒺藜',
    'chill-reunion': '寒蝉',
    'chill-zhuo-kai': '寒蝉 楷',
    'ark-pixel-12px-mono-zh-hans': '方舟像素 像素',
    'ark-pixel-12px-prop-zh-hans': '方舟像素 像素',
    'child-fun-sans': '童趣',
};
const FONT_CN_HOSTS = ['https://cdn.jsdelivr.net/gh/', 'https://fastly.jsdelivr.net/gh/', 'https://gcore.jsdelivr.net/gh/'];
const FONT_CN_REPO = 'jaywcjlove/free-font@main/docs/';
const FONT_FONTSOURCE_API = 'https://api.fontsource.org/v1/fonts';
const FONT_FONTSOURCE_HOSTS = [
    'https://cdn.jsdelivr.net/fontsource/fonts/',
    'https://fastly.jsdelivr.net/fontsource/fonts/',
    'https://gcore.jsdelivr.net/fontsource/fonts/',
];
const FONT_CACHE_KEY = 'wbv-fontsource-catalog-v1';

const fontHash = (str) => {
    let h = 5381;
    const text = String(str || '');
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
    return h.toString(36);
};

function fontCnCategory(name, type) {
    const n = String(name || '');
    if (/像素|点阵|點陣|bitmap/i.test(n)) return 'pixel';
    if (/圆|圓/.test(n)) return 'yuan';
    if (type === '宋体') return 'songti';
    if (type === '黑体') return 'heiti';
    if (type === '楷体') return 'kaiti';
    if (type === '手绘体') return 'shouxie';
    if (type === '艺术体') return 'yishu';
    if (/宋|仿宋|明/.test(n)) return 'songti';
    if (/黑/.test(n)) return 'heiti';
    if (/楷/.test(n)) return 'kaiti';
    if (/手写|手寫|手绘|行书|草书|书法|毛笔/.test(n)) return 'shouxie';
    return 'other';
}

const CN_FONTS = CN_FONT_DATA.map(([family, path, type, license, size]) => ({
    id: `cn-${fontHash(path)}`,
    family,
    category: fontCnCategory(family, type),
    license: license || '',
    size: size || 0,
    path,
    source: 'cn',
    subsets: ['chinese-simplified'],
    weights: [],
}));

const fontCatalog = {
    list: CN_FONTS.slice(),
    ids: new Set(CN_FONTS.map((entry) => entry.id)),
    englishReady: false,
    englishPromise: null,
    warn: '',
};

function fontSizeText(bytes) {
    if (!bytes) return '';
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')}MB`;
    return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

function fontIsChinese(entry) {
    if (!entry) return false;
    if (entry.source === 'cn') return true;
    if (entry.local) return /[\u4e00-\u9fff]/.test(entry.family || '');
    const subs = entry.subsets || [];
    return subs.includes('chinese-simplified') || subs.includes('chinese-traditional') || subs.includes('chinese-hongkong');
}

function fontSearchText(entry) {
    const parts = [entry.id || '', entry.family || ''];
    const alias = FONT_ALIASES[entry.id];
    if (alias) parts.push(alias);
    parts.push(FONT_CAT_LABELS[entry.category] || '');
    if (entry.license) parts.push(entry.license);
    if (fontIsChinese(entry)) parts.push('中文 汉字 简体 中国');
    return parts.join(' ').toLowerCase();
}

function fontMetaText(entry) {
    const parts = [];
    if (entry.local) parts.push('本地导入');
    else if (fontIsChinese(entry)) parts.push('中文');
    parts.push(FONT_CAT_LABELS[entry.category] || entry.category || '');
    if (entry.size) parts.push(fontSizeText(entry.size));
    const weights = entry.weights || [];
    if (weights.length === 1) parts.push(`字重 ${weights[0]}`);
    else if (weights.length > 1) parts.push(`字重 ${weights[0]}-${weights[weights.length - 1]}`);
    if (entry.license && !entry.local) parts.push(entry.license);
    return parts.filter(Boolean).join(' · ');
}

function fetchJsonWithTimeout(url, timeout = 8000) {
    return new Promise((resolve, reject) => {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        let done = false;
        const timer = setTimeout(() => {
            if (done) return;
            done = true;
            try { controller?.abort(); } catch { /* ignore */ }
            reject(new Error('请求超时'));
        }, timeout);
        fetch(url, { mode: 'cors', signal: controller?.signal }).then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
        }).then((data) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve(data);
        }, (error) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            reject(error);
        });
    });
}

function slimFontCatalog(list) {
    const out = [];
    for (const f of list || []) {
        if (!f?.id || !f?.family) continue;
        out.push({
            id: f.id,
            family: f.family,
            category: f.category || 'other',
            subsets: Array.isArray(f.subsets) ? f.subsets : [],
            weights: Array.isArray(f.weights) ? f.weights : [],
            license: f.license || '',
            source: 'fontsource',
        });
    }
    return out;
}

function readFontCache() {
    try {
        const raw = localStorage.getItem(FONT_CACHE_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (!data || !Array.isArray(data.list) || !data.list.length) return null;
        if (Date.now() - (data.ts || 0) > 7 * 24 * 3600 * 1000) return null;
        return data.list;
    } catch {
        return null;
    }
}

function writeFontCache(list) {
    try { localStorage.setItem(FONT_CACHE_KEY, JSON.stringify({ ts: Date.now(), list })); } catch { /* ignore */ }
}

function mergeEnglishFonts(list) {
    const out = CN_FONTS.slice();
    for (const entry of list || []) {
        if (!entry?.id || FONT_SKIP_DUP[entry.id]) continue;
        out.push(entry);
    }
    fontCatalog.list = out;
    fontCatalog.ids = new Set(out.map((entry) => entry.id));
    fontCatalog.englishReady = true;
}

function ensureEnglishFonts() {
    if (fontCatalog.englishReady) return Promise.resolve(fontCatalog.list);
    if (fontCatalog.englishPromise) return fontCatalog.englishPromise;
    const cached = readFontCache();
    if (cached) {
        mergeEnglishFonts(cached);
        return Promise.resolve(fontCatalog.list);
    }
    fontCatalog.warn = '';
    fontCatalog.englishPromise = fetchJsonWithTimeout(FONT_FONTSOURCE_API, 8000).then((data) => {
        const slim = slimFontCatalog(data);
        if (!slim.length) throw new Error('字体列表为空');
        writeFontCache(slim);
        mergeEnglishFonts(slim);
        return fontCatalog.list;
    }).catch((error) => {
        fontCatalog.warn = error?.message || '网络错误';
        fontCatalog.englishPromise = null;
        return fontCatalog.list;
    });
    return fontCatalog.englishPromise;
}

function fontExtOf(name) {
    const match = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(String(name || ''));
    return match ? match[1].toLowerCase() : 'ttf';
}

async function fetchFontBlob(url, timeout) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer;
    try {
        const res = await Promise.race([
            fetch(url, { mode: 'cors', signal: controller?.signal }),
            new Promise((_, reject) => {
                timer = setTimeout(() => {
                    try { controller?.abort(); } catch { /* ignore */ }
                    reject(new Error('下载超时'));
                }, timeout);
            }),
        ]);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob.size) throw new Error('字体文件为空');
        return blob;
    } finally {
        clearTimeout(timer);
    }
}

async function downloadFontFile(entry) {
    if (entry.source === 'cn') {
        const encoded = String(entry.path || '').split('/').map(encodeURIComponent).join('/');
        for (const host of FONT_CN_HOSTS) {
            try {
                const blob = await fetchFontBlob(`${host}${FONT_CN_REPO}${encoded}`, 60000);
                return { blob, ext: fontExtOf(entry.path) };
            } catch { /* 换下一个镜像 */ }
        }
        throw new Error('字体文件无法访问，请检查网络后重试');
    }
    const weights = Array.isArray(entry.weights) && entry.weights.length ? entry.weights : [400];
    const weight = weights.includes(400) ? 400
        : weights.reduce((best, value) => (Math.abs(value - 400) < Math.abs(best - 400) ? value : best), weights[0]);
    const subsets = Array.isArray(entry.subsets) && entry.subsets.length ? entry.subsets : ['latin'];
    const preferred = fontIsChinese(entry)
        ? ['chinese-simplified', 'chinese-traditional', 'chinese-hongkong', 'latin']
        : ['latin', 'latin-ext'];
    const candidates = preferred.filter((subset) => subsets.includes(subset));
    if (!candidates.length) candidates.push(subsets[0]);
    const id = encodeURIComponent(entry.id);
    for (const subset of candidates) {
        for (const host of FONT_FONTSOURCE_HOSTS) {
            try {
                const blob = await fetchFontBlob(`${host}${id}@latest/${subset}-${weight}-normal.woff2`, 30000);
                return { blob, ext: 'woff2' };
            } catch { /* 换下一个镜像或子集 */ }
        }
    }
    throw new Error('字体下载失败，请检查网络后重试');
}

const MAX_LAYERS = 24;
const WIDTH = 640;
const EXPORT_SCALE = 2;
const within = (value, low, high) => Math.min(high, Math.max(low, value));
const angleOf = (layer) => Number.isFinite(layer.rotation) ? within(layer.rotation, -180, 180) : 0;
const roundFine = (value) => Math.round(value * 10) / 10;

function downloadCover(blob, name) {
    const basename = [...name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim()].slice(0, 80).join('') || '世界书';
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${basename}-封面.png`;
    document.body.append(link);
    try { link.click(); } finally {
        link.remove();
        // 留出时间让浏览器读取下载内容，尤其是移动端。
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
}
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
                <p class="wbv-cover-stage-note">拖动图层移动，拖图片角上的方块缩放。画布聚焦时，方向键移动 1 px，Shift＋方向键移动 10 px。</p>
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
                    <p>选中文字后，点属性里的「字体」可搜索并下载更多字体；也可上传单个 TTF、OTF、WOFF 或 WOFF2 字体文件。</p>
                </section>
                <div class="wbv-cover-properties" data-cover="properties" hidden>
                    <div data-cover="text-properties" hidden>
                        <label>文字内容<textarea data-cover="text" rows="2" maxlength="120"></textarea></label>
                        <div class="wbv-cover-fields">
                            <label>字体<button type="button" data-cover="font-open" class="wbv-cover-fontbtn" aria-haspopup="dialog"><span data-cover="font-name"></span><span class="wbv-cover-fontbtn-arrow" aria-hidden="true">选择 ›</span></button></label>
                            <label>文字颜色<input type="color" data-cover="color" value="#ffffff"></label>
                        </div>
                        <label>字形<select data-cover="font-style">
                            <option value="preset">跟随字体预设</option>
                            <option value="normal">常规</option>
                            <option value="italic">斜体</option>
                        </select></label>
                    </div>
                    <label class="wbv-cover-size"><span data-cover="size-label">大小</span>
                        <input type="range" data-cover="size" step="0.1" aria-label="选中内容的大小">
                    </label>
                    <div class="wbv-cover-position">
                        <label>中心 X（px）<input type="number" inputmode="decimal" data-cover="x" step="0.1"></label>
                        <label>中心 Y（px）<input type="number" inputmode="decimal" data-cover="y" step="0.1"></label>
                        <label>旋转（°）<input type="number" inputmode="decimal" data-cover="rotation" min="-180" max="180" step="0.1" aria-label="旋转角度（度）"></label>
                    </div>
                    <input type="range" data-cover="rotation-range" min="-180" max="180" step="0.1" aria-label="旋转角度滑块">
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
                <button type="button" data-cover="export" title="下载当前封面草稿，不保存或应用" disabled>导出 PNG</button>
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
    let pickerEl = null, pickerState = { query: '', filter: 'all', limit: 30 };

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
        get('export').disabled = busy || !ready;
        body.toggleAttribute('aria-busy', busy);
    }
    const dismiss = () => {
        if (disposed) return;
        disposed = true;
        if (pickerEl) {
            try { pickerEl.close(); } catch { /* ignore */ }
            pickerEl.remove();
            pickerEl = null;
        }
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
        get('x').max = String(canvas.width);
        get('y').max = String(canvas.height);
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
        if (pickerEl?.open) refreshPicker();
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
        updateSize(layer);
        if (text) {
            if (get('text').value !== layer.text) get('text').value = layer.text;
            updateFontField();
            get('color').value = layer.color;
            get('font-style').value = layer.fontStyle === 'italic' || layer.fontStyle === 'normal' ? layer.fontStyle : 'preset';
        }
    }

    function updateSize(layer) {
        const size = roundFine(layer.size);
        get('size').value = String(size);
        get('size-label').textContent = layer.kind === 'text' ? `字号 · ${size}` : `大小 · ${size}%`;
    }

    function updatePosition() {
        const layer = activeLayer();
        if (!layer) return;
        get('x').value = String(roundFine(layer.x * canvas.width));
        get('y').value = String(roundFine(layer.y * canvas.height));
        get('rotation').value = get('rotation-range').value = String(roundFine(angleOf(layer)));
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
        const [,, weight, presetStyle] = PRESETS[layer.font] || ['', '', 400, 'normal'];
        const style = layer.fontStyle === 'italic' || layer.fontStyle === 'normal' ? layer.fontStyle : presetStyle;
        const family = PRESETS[layer.font]?.[1] ?? `"wbv-cover-${layer.font}", sans-serif`;
        const lines = layer.text.replace(/\r/g, '').split('\n').slice(0, 6);
        const measured = (size) => {
            const font = `${style} ${weight} ${size}px ${family}`;
            context.font = font;
            const ink = lines.map((line) => context.measureText(line));
            const left = Math.max(0, ...ink.map((m) => m.actualBoundingBoxLeft || 0));
            const right = Math.max(3, ...ink.map((m) => Math.max(m.width, m.actualBoundingBoxRight || 0)));
            const ascent = Math.max(size * .84, ...ink.map((m) => m.actualBoundingBoxAscent || 0));
            const descent = Math.max(size * .25, ...ink.map((m) => m.actualBoundingBoxDescent || 0));
            const leading = Math.max(size * 1.17, ascent + descent + size * .07);
            return { w: left + right + 4, h: ascent + descent + (lines.length - 1) * leading + 4, left, ascent, leading, lines, font };
        };
        const natural = measured(layer.size);
        const fit = Math.min(1, (maxW - 5) / natural.w, (maxH - 5) / natural.h);
        return fit < 1 ? measured(layer.size * fit) : natural;
    }

    function editableArea() {
        const { width: w, height: h } = canvas;
        const pad = Math.min(w, h) * .035;
        const left = modelId === 'cloth' ? Math.max(pad, w * .13) : pad;
        return { left, top: pad, width: w - left - pad, height: h - 2 * pad };
    }

    function layoutLayers() {
        const { width: w, height: h } = canvas;
        const area = editableArea();
        const boxes = [];
        ctx.save();
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        for (const layer of draft.layers) {
            const image = layer.kind === 'image' ? images.get(layer.asset) : null;
            if (layer.kind === 'image' && !image) continue;
            const text = !image && textLayout(ctx, layer, area.width, area.height);
            const aspect = image ? image.naturalWidth / image.naturalHeight : 1;
            const angle = angleOf(layer) * Math.PI / 180;
            const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
            let width = text ? text.w : w * layer.size / 100;
            let height = text ? text.h : width / aspect;
            const fit = Math.min(1, area.width / (width * cos + height * sin), area.height / (width * sin + height * cos));
            width *= fit;
            height *= fit;
            const halfW = Math.min(area.width, width * cos + height * sin) / 2;
            const halfH = Math.min(area.height, width * sin + height * cos) / 2;
            const centerX = within(layer.x * w, area.left + halfW, area.left + area.width - halfW);
            const centerY = within(layer.y * h, area.top + halfH, area.top + area.height - halfH);
            // 写回实际中心，坐标输入、拖动和重新打开时使用同一位置。
            layer.x = centerX / w;
            layer.y = centerY / h;
            boxes.push({ layer, image, text, width, height, centerX, centerY, angle, fit });
        }
        ctx.restore();
        return boxes;
    }

    function paintArt(context, boxes) {
        const { width: w, height: h } = canvas;
        const background = images.get(draft.background?.id);
        if (background) {
            const scale = Math.max(w / background.naturalWidth, h / background.naturalHeight);
            const bw = background.naturalWidth * scale, bh = background.naturalHeight * scale;
            context.drawImage(background, (w - bw) / 2, (h - bh) / 2, bw, bh);
        }
        const area = editableArea();
        context.save();
        context.beginPath();
        context.rect(area.left, area.top, area.width, area.height);
        context.clip();
        context.textBaseline = 'alphabetic';
        context.textAlign = 'left';
        for (const box of boxes) {
            const { layer, image, text, width, height, centerX, centerY, angle, fit } = box;
            context.save();
            context.translate(centerX, centerY);
            context.rotate(angle);
            if (image) context.drawImage(image, -width / 2, -height / 2, width, height);
            else {
                context.scale(fit, fit);
                context.font = text.font;
                context.fillStyle = layer.color;
                text.lines.forEach((line, i) => context.fillText(line,
                    -text.w / 2 + text.left + 2, -text.h / 2 + text.ascent + 2 + i * text.leading));
            }
            context.restore();
        }
        context.restore();
    }

    function redraw() {
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        hits = layoutLayers();
        paintArt(ctx, hits);
        const area = editableArea();
        ctx.save();
        ctx.strokeStyle = 'rgba(0,0,0,.52)';
        ctx.lineWidth = 4;
        ctx.strokeRect(area.left, area.top, area.width, area.height);
        ctx.strokeStyle = 'rgba(255,255,255,.64)';
        ctx.lineWidth = 2;
        ctx.setLineDash([9, 7]);
        ctx.strokeRect(area.left, area.top, area.width, area.height);
        const hit = hits.find(({ layer }) => layer.id === selected);
        if (hit) {
            const x = -hit.width / 2, y = -hit.height / 2;
            ctx.translate(hit.centerX, hit.centerY);
            ctx.rotate(hit.angle);
            ctx.setLineDash([]);
            ctx.lineWidth = 5;
            ctx.strokeStyle = '#151515';
            ctx.strokeRect(x, y, hit.width, hit.height);
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#ffffff';
            ctx.strokeRect(x, y, hit.width, hit.height);
            if (hit.image) {
                const size = handleSize(hit);
                ctx.fillStyle = '#151515';
                ctx.fillRect(hit.width / 2 - size, hit.height / 2 - size, size, size);
                ctx.strokeRect(hit.width / 2 - size, hit.height / 2 - size, size, size);
            }
        }
        ctx.restore();
        updatePosition();
    }

    function handleSize(box) {
        return Math.min(box.width, box.height, within(9 * canvas.width / (canvas.clientWidth || WIDTH), 14, 58));
    }

    function rotatePoint(x, y, angle) {
        const cos = Math.cos(angle), sin = Math.sin(angle);
        return { x: x * cos - y * sin, y: x * sin + y * cos };
    }

    function renderCoverBlob(scale = 1, includeFaceColor = false) {
        const output = document.createElement('canvas');
        const { width: w, height: h } = canvas;
        output.width = w * scale;
        output.height = h * scale;
        const context = output.getContext('2d');
        if (!context || !canvas.parentElement || !w || !h) throw new Error('无法创建封面导出画布。');
        context.scale(scale, scale);
        if (includeFaceColor) {
            context.fillStyle = getComputedStyle(canvas.parentElement).backgroundColor;
            context.fillRect(0, 0, w, h);
        }
        // 单独渲染，不擦掉预览上的参考线，也不写入已经保存的封面。
        paintArt(context, hits);
        return canvasBlob(output);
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
            const result = await action();
            if (current()) status(result);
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
        return `已上传并应用字体：${displayFontName(asset.name)}`;
    });

    /* ---------- 字体选择弹窗（搜索 + 分类筛选 + 下载/使用） ---------- */
    function displayFontName(name) {
        return String(name || '').replace(/\.[^.]+$/, '').trim() || '未命名字体';
    }

    function fontLabelOf(id) {
        if (!id) return '系统默认字体';
        if (Object.hasOwn(PRESETS, id)) return PRESETS[id][0];
        const asset = assets.get(id);
        return asset?.kind === 'font' ? displayFontName(asset.name) : '字体未找到';
    }

    function updateFontField() {
        const layer = activeLayer();
        if (layer?.kind !== 'text') return;
        const name = get('font-name');
        name.textContent = fontLabelOf(layer.font);
        name.title = name.textContent;
    }

    function isFontDownloaded(id) {
        return assets.get(id)?.kind === 'font';
    }

    function localFontEntries() {
        const out = [];
        for (const asset of assets.values()) {
            if (asset.kind !== 'font' || fontCatalog.ids.has(asset.id)) continue;
            out.push({
                id: asset.id,
                family: displayFontName(asset.name),
                category: 'other',
                license: '本地导入',
                size: asset.blob?.size || 0,
                source: 'local',
                local: true,
                subsets: [],
                weights: [],
            });
        }
        return out;
    }

    function filterFontList(query, filter) {
        const words = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        const catFilters = { songti: 1, heiti: 1, kaiti: 1, shouxie: 1, yuan: 1, pixel: 1, yishu: 1 };
        const list = localFontEntries().concat(fontCatalog.list);
        const out = [];
        for (const entry of list) {
            if (filter === 'downloaded' && !isFontDownloaded(entry.id)) continue;
            if (filter === 'english' && fontIsChinese(entry)) continue;
            if (catFilters[filter] && entry.category !== filter) continue;
            if (words.length) {
                const text = fontSearchText(entry);
                if (!words.every((word) => text.includes(word))) continue;
            }
            out.push(entry);
        }
        out.sort((a, b) => {
            const la = a.local ? 0 : 1, lb = b.local ? 0 : 1;
            if (la !== lb) return la - lb;
            const ca = fontIsChinese(a) ? 0 : 1, cb = fontIsChinese(b) ? 0 : 1;
            if (ca !== cb) return ca - cb;
            return String(a.family).localeCompare(String(b.family));
        });
        return out;
    }

    function setPickerStatus(text = '', error = false) {
        const el = pickerEl?.querySelector('[data-fp="status"]');
        if (!el) return;
        el.textContent = text;
        el.classList.toggle('is-error', error);
    }

    function closeFontPicker() {
        if (!pickerEl?.open) return;
        try { pickerEl.close(); } catch { /* ignore */ }
    }

    function applyFontToLayer(id) {
        const layer = activeLayer();
        if (layer?.kind !== 'text') return;
        layer.font = id;
        updateControls();
        redraw();
    }

    async function useDownloadedFont(entry) {
        if (working) return;
        const layer = activeLayer();
        if (layer?.kind !== 'text') return;
        lock(true);
        try {
            await ensureFont(entry.id);
            if (!current()) return;
            if (activeLayer()?.kind === 'text') activeLayer().font = entry.id;
            updateControls();
            redraw();
            closeFontPicker();
            status(`已应用字体：${entry.family}`);
        } catch (error) {
            console.warn('[WBV] 字体载入失败', error);
            if (current()) setPickerStatus(error?.message || '字体载入失败', true);
        } finally {
            if (current()) lock(false);
        }
    }

    async function downloadAndUseFont(entry, button) {
        if (working) return;
        const layer = activeLayer();
        if (layer?.kind !== 'text') return;
        button.disabled = true;
        button.textContent = '下载中…';
        setPickerStatus(`正在下载「${entry.family}」…`);
        lock(true);
        try {
            const { blob, ext } = await downloadFontFile(entry);
            if (!current()) return;
            const asset = { id: entry.id, kind: 'font', name: `${entry.family}.${ext}`, blob };
            const previous = assets.get(entry.id);
            assets.set(asset.id, asset);
            try {
                await ensureFont(asset.id);
                if (!current()) return;
                await library.addAsset(asset);
            } catch (error) {
                if (previous) assets.set(entry.id, previous);
                else assets.delete(entry.id);
                if (typefaces.has(asset.id)) {
                    document.fonts.delete(typefaces.get(asset.id));
                    typefaces.delete(asset.id);
                }
                throw error;
            }
            if (!current()) return;
            if (activeLayer()?.kind === 'text') activeLayer().font = asset.id;
            updateAssets();
            updateControls();
            redraw();
            closeFontPicker();
            status(`已下载并应用字体：${entry.family}`);
        } catch (error) {
            console.warn('[WBV] 字体下载失败', error);
            if (current()) {
                setPickerStatus(error?.message || '字体下载失败，请检查网络后重试', true);
                if (button.isConnected) {
                    button.disabled = false;
                    button.textContent = '下载';
                }
            }
        } finally {
            if (current()) lock(false);
        }
    }

    function buildFontRow(entry, layer) {
        const row = document.createElement('div');
        row.className = 'wbv-fp-item';
        row.dataset.id = entry.id;
        const main = document.createElement('div');
        main.className = 'wbv-fp-item-main';
        const name = document.createElement('div');
        name.className = 'wbv-fp-item-name';
        name.textContent = entry.family;
        const meta = document.createElement('div');
        meta.className = 'wbv-fp-item-meta';
        meta.textContent = fontMetaText(entry);
        main.append(name, meta);
        row.append(main);
        const downloaded = isFontDownloaded(entry.id);
        if (downloaded) {
            const preview = () => { name.style.fontFamily = `"wbv-cover-${entry.id}", sans-serif`; };
            if (typefaces.has(entry.id)) preview();
            else void ensureFont(entry.id).then(() => { if (name.isConnected && current()) preview(); }).catch(() => {});
        }
        if (layer?.font === entry.id) {
            const check = document.createElement('span');
            check.className = 'wbv-fp-check';
            check.textContent = '使用中';
            row.append(check);
        } else if (downloaded) {
            const use = document.createElement('button');
            use.type = 'button';
            use.className = 'wbv-fp-btn primary';
            use.dataset.fpUse = entry.id;
            use.textContent = '使用';
            row.append(use);
        } else {
            const download = document.createElement('button');
            download.type = 'button';
            download.className = 'wbv-fp-btn';
            download.dataset.fpDownload = entry.id;
            download.textContent = '下载';
            row.append(download);
        }
        return row;
    }

    function renderPickerList() {
        if (!pickerEl) return;
        const layer = activeLayer();
        const listEl = pickerEl.querySelector('[data-fp="list"]');
        const countEl = pickerEl.querySelector('[data-fp="count"]');
        const results = filterFontList(pickerState.query, pickerState.filter);
        const query = pickerState.query.trim();
        let countText = `共 ${results.length} 款字体${query ? `（搜索：${query}）` : ''}`;
        if (!fontCatalog.englishReady && !fontCatalog.warn) countText += ' · 英文库加载中…';
        if (fontCatalog.warn) countText += ` · 英文库加载失败（不影响中文字体）：${fontCatalog.warn}`;
        countEl.textContent = countText;
        listEl.replaceChildren();
        if (!results.length) {
            const empty = document.createElement('div');
            empty.className = 'wbv-fp-empty';
            empty.textContent = pickerState.filter === 'downloaded'
                ? '还没有下载字体，切换到「全部」挑一款吧'
                : '没有找到匹配的字体';
            listEl.append(empty);
            return;
        }
        const shown = results.slice(0, pickerState.limit);
        for (const entry of shown) listEl.append(buildFontRow(entry, layer));
        if (results.length > shown.length) {
            const more = document.createElement('button');
            more.type = 'button';
            more.className = 'wbv-fp-more';
            more.dataset.fpMore = '1';
            more.textContent = `显示更多（还有 ${results.length - shown.length} 款）`;
            listEl.append(more);
        }
    }

    function renderPickerFilters() {
        const wrap = pickerEl.querySelector('[data-fp="filters"]');
        wrap.replaceChildren(...FONT_FILTERS.map(({ key, label }) => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'wbv-fp-chip';
            chip.dataset.fpFilter = key;
            chip.setAttribute('aria-pressed', String(pickerState.filter === key));
            chip.textContent = label;
            return chip;
        }));
    }

    function renderPickerPresets() {
        const layer = activeLayer();
        const wrap = pickerEl.querySelector('[data-fp="presets"]');
        wrap.replaceChildren(...Object.entries(PRESETS).map(([id, [label]]) => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'wbv-fp-chip';
            chip.dataset.fpPreset = id;
            chip.setAttribute('aria-pressed', String(layer?.font === id));
            chip.textContent = label;
            return chip;
        }));
    }

    function updatePickerLinks() {
        const query = pickerState.query.trim();
        const link100 = pickerEl.querySelector('[data-fp="link100"]');
        const linkTx = pickerEl.querySelector('[data-fp="linktx"]');
        if (link100) link100.href = query ? `https://www.100font.com/search.htm?keyword=${encodeURIComponent(query)}` : 'https://www.100font.com/';
        if (linkTx) linkTx.href = query ? `https://www.fonts.net.cn/font-search-result.html?q=${encodeURIComponent(query)}` : 'https://www.fonts.net.cn/';
    }

    function refreshPicker() {
        if (!pickerEl) return;
        const layer = activeLayer();
        const target = pickerEl.querySelector('[data-fp="target"]');
        if (target) target.textContent = layer?.kind === 'text'
            ? `当前文字：${(layer.text || '').trim().slice(0, 24) || '（空文字）'}`
            : '先在画布或「已添加的内容」里选中一段文字';
        renderPickerPresets();
        renderPickerFilters();
        updatePickerLinks();
        renderPickerList();
    }

    function buildFontPicker() {
        const dialog = document.createElement('dialog');
        dialog.className = 'wbv-modal wbv-modal-fontpicker';
        dialog.setAttribute('aria-label', '选择字体');
        dialog.innerHTML = `
            <header class="wbv-fp-head">
                <div><h3>选择字体</h3><p data-fp="target"></p></div>
                <button type="button" data-fp="close" aria-label="关闭字体选择">×</button>
            </header>
            <div class="wbv-fp-body">
                <div class="wbv-fp-presets">
                    <span class="wbv-fp-label">预设字体</span>
                    <div class="wbv-fp-chips" data-fp="presets"></div>
                </div>
                <input type="search" class="wbv-fp-search" data-fp="search" placeholder="搜索字体：中文名 / 英文名 / 风格" autocomplete="off" spellcheck="false">
                <div class="wbv-fp-chips" data-fp="filters"></div>
                <p class="wbv-fp-hint">中文来自 GitHub 免费商用字体库（350+ 款，可直接下载），英文来自 Fontsource。下载后保存在本机浏览器并加入素材库。<br>找不到想要的？去 <a data-fp="link100" href="https://www.100font.com/" target="_blank" rel="noopener">100font</a> 或 <a data-fp="linktx" href="https://www.fonts.net.cn/" target="_blank" rel="noopener">字体天下</a> 下载字体文件，再用「上传字体」导入。</p>
                <div class="wbv-fp-count" data-fp="count"></div>
                <div class="wbv-fp-list" data-fp="list"></div>
            </div>
            <footer class="wbv-fp-foot">
                <span class="wbv-fp-status" data-fp="status" role="status"></span>
                <button type="button" data-fp="upload">上传本地字体文件</button>
            </footer>
        `;
        dialog.addEventListener('cancel', (event) => {
            event.preventDefault();
            event.stopPropagation();
            closeFontPicker();
        });
        dialog.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') event.stopPropagation();
        });
        dialog.addEventListener('click', (event) => {
            if (event.target === dialog) closeFontPicker();
        });
        dialog.querySelector('[data-fp="close"]').addEventListener('click', closeFontPicker);
        dialog.querySelector('[data-fp="upload"]').addEventListener('click', () => {
            closeFontPicker();
            get('font-file').click();
        });
        const search = dialog.querySelector('[data-fp="search"]');
        search.addEventListener('input', () => {
            pickerState.query = search.value;
            pickerState.limit = 30;
            updatePickerLinks();
            renderPickerList();
        });
        dialog.querySelector('[data-fp="filters"]').addEventListener('click', (event) => {
            const chip = event.target.closest('[data-fp-filter]');
            if (!chip || pickerState.filter === chip.dataset.fpFilter) return;
            pickerState.filter = chip.dataset.fpFilter;
            pickerState.limit = 30;
            renderPickerFilters();
            renderPickerList();
            try { dialog.querySelector('[data-fp="list"]').scrollTop = 0; } catch { /* ignore */ }
        });
        dialog.querySelector('[data-fp="presets"]').addEventListener('click', (event) => {
            const chip = event.target.closest('[data-fp-preset]');
            if (!chip) return;
            applyFontToLayer(chip.dataset.fpPreset);
            closeFontPicker();
            status(`已应用字体：${fontLabelOf(chip.dataset.fpPreset)}`);
        });
        dialog.querySelector('[data-fp="list"]').addEventListener('click', (event) => {
            const more = event.target.closest('[data-fp-more]');
            if (more) {
                pickerState.limit += 30;
                renderPickerList();
                return;
            }
            const use = event.target.closest('[data-fp-use]');
            if (use) {
                const entry = fontCatalog.list.find((item) => item.id === use.dataset.fpUse)
                    || localFontEntries().find((item) => item.id === use.dataset.fpUse);
                if (entry) void useDownloadedFont(entry);
                return;
            }
            const download = event.target.closest('[data-fp-download]');
            if (download) {
                const entry = fontCatalog.list.find((item) => item.id === download.dataset.fpDownload);
                if (entry) void downloadAndUseFont(entry, download);
            }
        });
        (body.parentElement || document.body).appendChild(dialog);
        return dialog;
    }

    function openFontPicker() {
        const layer = activeLayer();
        if (layer?.kind !== 'text') return;
        if (!pickerEl) pickerEl = buildFontPicker();
        pickerState.query = '';
        pickerState.filter = 'all';
        pickerState.limit = 30;
        const search = pickerEl.querySelector('[data-fp="search"]');
        search.value = '';
        setPickerStatus('');
        refreshPicker();
        if (!pickerEl.open) pickerEl.showModal();
        try { search.focus({ preventScroll: true }); } catch { /* ignore */ }
        if (!fontCatalog.englishReady) {
            ensureEnglishFonts().then(() => { if (pickerEl?.open) refreshPicker(); });
        }
    }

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
    get('font-open').addEventListener('click', openFontPicker);
    for (const prop of ['size', 'color']) get(prop).addEventListener('input', (event) => {
        const layer = activeLayer();
        if (!layer) return;
        layer[prop] = prop === 'size' ? event.target.valueAsNumber : event.target.value;
        if (prop === 'size') updateSize(layer);
        redraw();
    });
    get('font-style').addEventListener('change', (event) => {
        const layer = activeLayer();
        if (layer?.kind !== 'text') return;
        const style = event.target.value;
        if (style === 'normal' || style === 'italic') layer.fontStyle = style;
        else delete layer.fontStyle;
        redraw();
    });
    for (const prop of ['x', 'y', 'rotation']) {
        const input = get(prop);
        input.addEventListener('change', () => {
            const layer = activeLayer(), value = input.valueAsNumber;
            if (!layer) return;
            if (Number.isFinite(value)) {
                if (prop === 'rotation') layer.rotation = within(roundFine(value), -180, 180);
                else {
                    const extent = prop === 'x' ? canvas.width : canvas.height;
                    layer[prop] = within(roundFine(value), 0, extent) / extent;
                }
            }
            redraw();
        });
        input.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            input.blur();
        });
    }
    get('rotation-range').addEventListener('input', (event) => {
        const layer = activeLayer();
        if (!layer) return;
        layer.rotation = event.target.valueAsNumber;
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
        const local = (box) => rotatePoint(x - box.centerX, y - box.centerY, -box.angle);
        const picked = hits.find(({ layer, image }) => layer.id === selected && image);
        const resize = picked && (() => {
            const p = local(picked), size = handleSize(picked);
            return Math.abs(p.x - (picked.width - size) / 2) <= size * .65
                && Math.abs(p.y - (picked.height - size) / 2) <= size * .65;
        })();
        const hit = resize ? picked : [...hits].reverse().find((box) => {
            const p = local(box);
            return Math.abs(p.x) <= box.width / 2 + 7 && Math.abs(p.y) <= box.height / 2 + 7;
        });
        selectLayer(hit?.layer.id ?? '');
        if (!hit) return;
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, layer: hit.layer, x, y, centerX: hit.layer.x, centerY: hit.layer.y,
            resize, width: hit.width, height: hit.height, angle: hit.angle };
    });
    canvas.addEventListener('pointermove', (event) => {
        if (working || drag?.id !== event.pointerId) return;
        const { x, y } = point(event);
        if (drag.resize) {
            const { x: dx, y: dy } = rotatePoint(x - drag.x, y - drag.y, -drag.angle);
            const slope = drag.height / drag.width;
            const area = editableArea();
            const cos = Math.abs(Math.cos(drag.angle)), sin = Math.abs(Math.sin(drag.angle));
            const maxWidth = Math.min(area.width / (cos + slope * sin), area.height / (sin + slope * cos));
            const delta = 2 * (dx + dy * slope) / (1 + slope * slope);
            drag.layer.size = within((drag.width + delta) / canvas.width * 100, 6, Math.max(6, Math.min(96, maxWidth / canvas.width * 100)));
            updateSize(drag.layer);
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
        const step = event.shiftKey ? 10 : 1;
        layer.x += direction[0] * step / canvas.width;
        layer.y += direction[1] * step / canvas.height;
        redraw();
    });

    get('export').addEventListener('click', () => {
        void task(async () => {
            const blob = await renderCoverBlob(EXPORT_SCALE, true);
            if (!current()) return;
            downloadCover(blob, name);
            return '已生成 PNG，草稿未保存到书架。';
        }, '正在生成封面 PNG…');
    });

    get('apply').addEventListener('click', () => {
        void task(async () => {
            const used = new Set(draft.layers.map((layer) => layer.asset || layer.font).filter((id) => assets.has(id)));
            const project = { ...draft, modelId, assets: [...used].map((id) => assets.get(id)) };
            const preview = draft.background || draft.layers.some((layer) => layer.kind === 'image' || layer.text.trim())
                ? await renderCoverBlob() : null;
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
