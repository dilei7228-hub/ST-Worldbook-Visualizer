/* SillyTavern 与 TauriTavern 的宿主适配。两端继续使用同一套书架和原版世界书编辑器。 */
export async function loadTavernHost() {
    const tauriHost = globalThis.__TAURITAVERN__;
    if (tauriHost || globalThis.__TAURITAVERN_MAIN_READY__) {
        await (tauriHost?.ready ?? globalThis.__TAURITAVERN_MAIN_READY__);
        const modules = await loadCompatibleModules();
        const host = globalThis.__TAURITAVERN__ ?? tauriHost ?? {};
        return {
            ...modules,
            loadCharacterChatBooks: createChatBookLoader(modules, host),
            loadGroupChatBooks: createGroupChatBookLoader(modules, host),
        };
    }

    const modules = await loadCompatibleModules();
    return {
        ...modules,
        loadCharacterChatBooks: createChatBookLoader(modules, null),
        loadGroupChatBooks: createGroupChatBookLoader(modules, null),
    };
}

async function loadCompatibleModules() {
    const [script, worldInfo, tokenizers, popup, i18n, utils] = await Promise.all([
        import('../../../../script.js'),
        import('../../../../scripts/world-info.js'),
        import('../../../../scripts/tokenizers.js'),
        import('../../../../scripts/popup.js'),
        import('../../../../scripts/i18n.js'),
        import('../../../../scripts/utils.js'),
    ]);
    // 较旧宿主没有用户模块；当前 SillyTavern 按账号隔离本机的历史。
    const user = await import('../../../../scripts/user.js').catch(() => null);
    const { Popup, POPUP_RESULT } = popup;
    const { getSanitizedFilename, equalsIgnoreCaseAndAccents, getCharaFilename } = utils;
    return {
        script, worldInfo, Popup, POPUP_RESULT, getSanitizedFilename,
        equalsIgnoreCaseAndAccents, getCharaFilename,
        getThumbnailUrl: utils.getThumbnailUrl,
        extractDataFromPng: utils.extractDataFromPng,
        translate: i18n.translate, getTokenCountAsync: tokenizers.getTokenCountAsync,
        getTokenizerModel: tokenizers.getTokenizerModel,
        getAccountHandle: () => user?.currentUser?.handle || null,
    };
}

function checkAbort(signal) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
}

async function eachLimited(items, limit, work) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(items.length, limit) }, async () => {
        while (next < items.length) await work(items[next++]);
    }));
}

const withoutJsonl = (name) => String(name ?? '').replace(/\.jsonl$/i, '');

async function postChatRequest(script, path, body, signal) {
    const context = globalThis.SillyTavern?.getContext?.();
    const headers = script.getRequestHeaders?.() ?? context?.getRequestHeaders?.()
        ?? { 'Content-Type': 'application/json' };
    const response = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body), signal });
    if (!response.ok) throw new Error(`${path} (${response.status})`);
    return await response.json();
}

async function readNativeChatMetadata(nativeChat, ref, signal) {
    const handle = nativeChat.open(ref);
    if (typeof handle.metadata?.get === 'function') {
        try {
            return await handle.metadata.get();
        } catch (error) {
            // 旧聊天可能没有 metadata 对象。摘要接口会将这种情况当作无绑定。
            checkAbort(signal);
            if (typeof handle.summary !== 'function') throw error;
        }
    }
    if (typeof handle.summary !== 'function') throw new Error('TauriTavern 聊天元数据接口不可用');
    const summary = await handle.summary({ includeMetadata: true });
    return summary?.chat_metadata;
}

// 只查匹配角色的本地单聊，不打开聊天、不切换角色，也不写入任何聊天记录。
export function createChatBookLoader({ script, worldInfo, getCharaFilename }, tauriHost) {
    const post = (path, body, signal) => postChatRequest(script, path, body, signal);
    const nativeChat = tauriHost?.api?.chat;
    const nativeOpen = typeof nativeChat?.open === 'function';
    const key = worldInfo.METADATA_KEY ?? 'world_info';

    return async (targets, { currentAvatar, currentChat, signal }) => {
        const books = new Map();
        let failed = false;

        function record(metadata, target) {
            const name = metadata?.[key];
            if (typeof name !== 'string' || !name.trim()) return;
            if (!books.has(name)) books.set(name, new Map());
            books.get(name).set(target.avatar, target);
        }

        await eachLimited(targets, 2, async (target) => {
            checkAbort(signal);
            const { avatar } = target;
            try {
                // ST 的聊天列表可以返回绑定元数据；TT 的列表只返回文件名和摘要。
                const chats = await post('/api/characters/chats', nativeOpen
                    ? { avatar_url: avatar, simple: true }
                    : { avatar_url: avatar, metadata: true }, signal);
                checkAbort(signal);
                // ST 在角色还没有聊天目录时也返回 { error: true }。
                if (!tauriHost && chats?.error === true) return;
                if (!Array.isArray(chats)) throw new Error('聊天列表格式不正确');
                const characterId = getCharaFilename?.(null, { manualAvatarKey: avatar })
                    ?? avatar.replace(/\.[^/.]+$/, '');
                await eachLimited(chats, 3, async (chat) => {
                    checkAbort(signal);
                    const fileName = chat?.file_name || chat?.file_id;
                    if (!fileName) return;
                    const chatId = chat?.file_id ?? withoutJsonl(fileName);
                    if (avatar === currentAvatar && String(chatId) === String(currentChat)) return;
                    try {
                        if (nativeOpen) {
                            record(await readNativeChatMetadata(nativeChat, { kind: 'character', characterId, fileName }, signal), target);
                        } else if (chat?.chat_metadata || !tauriHost) {
                            record(chat?.chat_metadata, target);
                        } else {
                            // 无原生接口的旧版 TT：兼容路由只作回退，不用于新版 TT 或 ST。
                            const payload = await post('/api/chats/get', {
                                avatar_url: avatar, file_name: chatId, allow_not_found: true,
                            }, signal);
                            record(payload?.[0]?.chat_metadata, target);
                        }
                    } catch (error) {
                        checkAbort(signal);
                        failed = true;
                        console.warn('[WBV] 读取聊天书绑定失败', error);
                    }
                });
            } catch (error) {
                checkAbort(signal);
                failed = true;
                console.warn('[WBV] 读取角色的聊天列表失败', error);
            }
        });

        checkAbort(signal);
        return { books, failed };
    };
}

// 读取当前账号的群聊绑定。只保留书名，不切换聊天，也不修改聊天记录。
export function createGroupChatBookLoader({ script, worldInfo }, tauriHost) {
    const nativeChat = tauriHost?.api?.chat;
    const key = worldInfo.METADATA_KEY ?? 'world_info';
    return async (groups, { currentGroup, currentChat, signal }) => {
        groups ??= await postChatRequest(script, '/api/groups/all', {}, signal);
        if (!Array.isArray(groups)) throw new Error('群聊列表格式不正确');
        checkAbort(signal);
        const chats = new Map();
        for (const group of groups) {
            const ids = [...(Array.isArray(group?.chats) ? group.chats : []), group?.chat_id];
            for (const id of ids) {
                if (id == null || id === '') continue;
                const chatId = withoutJsonl(id);
                if (currentGroup != null && String(currentGroup) === String(group.id)
                    && chatId === withoutJsonl(currentChat)) continue;
                const legacy = id === group.chat_id ? group.chat_metadata : group.past_metadata?.[chatId];
                chats.set(chatId, legacy);
            }
        }
        const names = new Set();
        let failed = false;
        await eachLimited([...chats], 3, async ([chatId, legacy]) => {
            checkAbort(signal);
            try {
                // 旧 ST 把群聊元数据放在群组设置里，新 ST 放在聊天头部。
                const metadata = typeof nativeChat?.open === 'function'
                    ? await readNativeChatMetadata(nativeChat, { kind: 'group', chatId }, signal)
                    : (await postChatRequest(script, '/api/chats/group/get', { id: chatId, allow_not_found: true }, signal))?.[0]?.chat_metadata;
                const name = (metadata ?? legacy)?.[key];
                if (typeof name === 'string' && name.trim()) names.add(name);
            } catch (error) {
                checkAbort(signal);
                failed = true;
                if (typeof legacy?.[key] === 'string' && legacy[key].trim()) names.add(legacy[key]);
                console.warn('[WBV] 读取群聊书绑定失败', error);
            }
        });
        checkAbort(signal);
        return { names, failed };
    };
}
