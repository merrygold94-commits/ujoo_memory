/* 우주서재 (ujoo_memory) - src/db.js
   Supabase user_memory_ledger / user_memory_scenes CRUD + 방별 메모리 캐시 + DB 전체 메시지 조회 */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  // chatId -> { loaded, loadingPromise, ledger, scenes, error }
  const cache = new Map();
  let schemaMissingMsg = "";

  function getSB() {
    const api = window.__ujooSB;
    if (!api || typeof api.getClient !== "function") {
      throw new Error("Supabase 클라이언트를 찾을 수 없습니다.");
    }
    const user = api.getUser?.();
    if (!user?.id) {
      throw new Error("로그인 후 우주서재를 사용할 수 있습니다.");
    }
    return { api, sb: api.getClient(), userId: user.id };
  }

  function isMissingTable(error) {
    if (!error) return false;
    const code = String(error.code || "");
    const msg = String(error.message || "");
    return code === "PGRST205" || code === "42P01" || /user_memory_(ledger|scenes).*does not exist|could not find the table/i.test(msg);
  }

  function formatErr(label, error) {
    if (isMissingTable(error)) {
      schemaMissingMsg = "Supabase에 user_memory_ledger / user_memory_scenes 테이블이 아직 없습니다. 최신 schema.sql을 SQL Editor에서 실행해 주세요.";
      return new Error(schemaMissingMsg);
    }
    return new Error(`${label}: ${error?.message || "알 수 없는 오류"}`);
  }

  function getEntry(chatId) {
    const key = String(chatId || "");
    if (!cache.has(key)) {
      cache.set(key, {
        loaded: false,
        loadingPromise: null,
        ledger: NS.core.emptyLedger(key),
        scenes: [],
        error: ""
      });
    }
    return cache.get(key);
  }

  function getCached(chatId) {
    return chatId ? cache.get(String(chatId)) || null : null;
  }

  function clearCache() {
    cache.clear();
    schemaMissingMsg = "";
  }

  async function ensureLoaded(chatId, { force = false } = {}) {
    if (!chatId) return null;
    const entry = getEntry(chatId);
    if (entry.loaded && !force) return entry;
    if (entry.loadingPromise && !force) return entry.loadingPromise;

    const job = (async () => {
      try {
        const { sb, userId } = getSB();
        const { TABLES, normalizeSettings } = NS.config;
        const { normalizeThread, normalizeFact, normalizeScene } = NS.core;

        const [ledgerRes, scenesRes] = await Promise.all([
          sb.from(TABLES.ledger)
            .select("chat_id, threads, facts, settings, updated_at")
            .eq("user_id", userId)
            .eq("chat_id", String(chatId))
            .maybeSingle(),
          sb.from(TABLES.scenes)
            .select("scene_id, title, summary, time_label, place, events, keywords, start_index, end_index, source, created_at, updated_at")
            .eq("user_id", userId)
            .eq("chat_id", String(chatId))
            .order("end_index", { ascending: true, nullsFirst: false })
            .order("created_at", { ascending: true })
        ]);

        if (ledgerRes.error) throw formatErr("기억 장부 불러오기 실패", ledgerRes.error);
        if (scenesRes.error) throw formatErr("장면 카드 불러오기 실패", scenesRes.error);

        const row = ledgerRes.data;
        entry.ledger = {
          chat_id: String(chatId),
          threads: Array.isArray(row?.threads) ? row.threads.map(normalizeThread) : [],
          facts: Array.isArray(row?.facts) ? row.facts.map(normalizeFact).filter((f) => f.text) : [],
          settings: normalizeSettings(row?.settings)
        };
        entry.scenes = Array.isArray(scenesRes.data) ? scenesRes.data.map(normalizeScene) : [];
        entry.loaded = true;
        entry.error = "";
        schemaMissingMsg = "";
      } catch (err) {
        entry.error = err?.message || "기억 데이터를 불러오지 못했습니다.";
        console.warn("[UjooMemory]", entry.error);
      } finally {
        entry.loadingPromise = null;
      }
      return entry;
    })();

    entry.loadingPromise = job;
    return job;
  }

  async function saveLedger(chatId, ledgerInput) {
    const { sb, userId } = getSB();
    const { TABLES, normalizeSettings } = NS.config;
    const { normalizeThread, normalizeFact } = NS.core;
    const clean = {
      user_id: userId,
      chat_id: String(chatId),
      threads: (Array.isArray(ledgerInput?.threads) ? ledgerInput.threads : []).map(normalizeThread),
      facts: (Array.isArray(ledgerInput?.facts) ? ledgerInput.facts : []).map(normalizeFact).filter((f) => f.text),
      settings: normalizeSettings(ledgerInput?.settings)
    };
    const { error } = await sb
      .from(TABLES.ledger)
      .upsert(clean, { onConflict: "user_id,chat_id" });
    if (error) throw formatErr("기억 장부 저장 실패", error);

    const entry = getEntry(chatId);
    entry.ledger = {
      chat_id: clean.chat_id,
      threads: clean.threads,
      facts: clean.facts,
      settings: clean.settings
    };
    entry.loaded = true;
    entry.error = "";
    return entry.ledger;
  }

  async function upsertScenes(chatId, scenesInput) {
    const list = (Array.isArray(scenesInput) ? scenesInput : [scenesInput]).filter(Boolean);
    if (!list.length) return [];
    const { sb, userId } = getSB();
    const { TABLES } = NS.config;
    const { normalizeScene } = NS.core;

    const normalized = list.map(normalizeScene);
    const rows = normalized.map((s) => ({
      user_id: userId,
      chat_id: String(chatId),
      scene_id: s.scene_id,
      title: s.title,
      summary: s.summary,
      time_label: s.time_label,
      place: s.place,
      events: typeof NS.core.packSceneEvents === "function" ? NS.core.packSceneEvents(s) : s.events,
      keywords: s.keywords,
      start_index: s.start_index,
      end_index: s.end_index,
      source: s.source
    }));

    const { error } = await sb
      .from(TABLES.scenes)
      .upsert(rows, { onConflict: "user_id,chat_id,scene_id" });
    if (error) throw formatErr("장면 카드 저장 실패", error);

    const entry = getEntry(chatId);
    const map = new Map(entry.scenes.map((x) => [x.scene_id, x]));
    for (const s of normalized) map.set(s.scene_id, s);
    entry.scenes = [...map.values()].sort((a, b) => {
      const ae = a.end_index == null ? Number.MAX_SAFE_INTEGER : a.end_index;
      const be = b.end_index == null ? Number.MAX_SAFE_INTEGER : b.end_index;
      if (ae !== be) return ae - be;
      return String(a.created_at || "").localeCompare(String(b.created_at || ""));
    });
    entry.loaded = true;
    entry.error = "";
    return normalized;
  }

  async function deleteScene(chatId, sceneId) {
    const { sb, userId } = getSB();
    const { TABLES } = NS.config;
    const { error } = await sb
      .from(TABLES.scenes)
      .delete()
      .eq("user_id", userId)
      .eq("chat_id", String(chatId))
      .eq("scene_id", String(sceneId));
    if (error) throw formatErr("장면 카드 삭제 실패", error);

    const entry = getEntry(chatId);
    entry.scenes = entry.scenes.filter((s) => s.scene_id !== String(sceneId));
    if (NS.vectors?.deleteVector) {
      NS.vectors.deleteVector(chatId, sceneId).catch(() => {});
    }
    return true;
  }

  /** 이 방의 모든 기억(장면·장부·인물 정보·수첩·챕터·트래커·벡터)을 비우고 사용자 설정(모델·창 크기 등)은 유지 */
  async function clearRoomMemory(chatId) {
    const { sb, userId } = getSB();
    const { TABLES } = NS.config;
    const key = String(chatId);

    const { error } = await sb
      .from(TABLES.scenes)
      .delete()
      .eq("user_id", userId)
      .eq("chat_id", key);
    if (error && !isMissingTable(error)) throw formatErr("장면 카드 전체 삭제 실패", error);

    if (NS.vectors?.clearChatVectors) {
      await NS.vectors.clearChatVectors(key).catch(() => {});
    }

    const entry = getEntry(key);
    const prevSettings = entry.ledger?.settings || NS.config.normalizeSettings({});
    const nextSettings = NS.config.normalizeSettings({
      ...prevSettings,
      hiddenPeople: [],
      chapters: [],
      relations: [],
      places: [],
      keepsakes: [],
      trackers: [],
      notebook: [],
      dismissedConflicts: [],
      lastFoldedIndex: -1,
      lastFoldedMsgId: "",
      lastFoldedAt: 0
    });
    const nextLedger = {
      chat_id: key,
      threads: [],
      facts: [],
      settings: nextSettings
    };
    await saveLedger(key, nextLedger);
    entry.scenes = [];
    entry.loaded = true;
    entry.error = "";
    try { localStorage.removeItem("ujoo_mem_import_checkpoint"); } catch (_) {}
    return true;
  }

  /** 무한 스크롤 상태와 무관하게 항상 Supabase DB(user_messages)에서 전체 대화 조회 */
  async function fetchAllChatMessages(chatId) {
    const { api, sb, userId } = getSB();
    if (typeof api.fetchAllMessagesFromDB === "function") {
      return await api.fetchAllMessagesFromDB(String(chatId));
    }
    // 구버전 supabase-client 호환 fallback
    const all = [];
    const PAGE = 100;
    let from = 0;
    while (true) {
      const { data, error } = await sb
        .from("user_messages")
        .select("message_id, msg_index, role, data")
        .eq("user_id", userId)
        .eq("chat_id", String(chatId))
        .order("msg_index", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw formatErr("전체 메시지 조회 실패", error);
      if (!Array.isArray(data) || !data.length) break;
      for (const row of data) {
        const m = row.data && typeof row.data === "object" ? { ...row.data } : { role: row.role || "ai", text: "" };
        m.id = String(row.message_id || m.id || "");
        if (!m.role && row.role) m.role = row.role;
        m._msgIndex = Number(row.msg_index);
        all.push(m);
      }
      if (data.length < PAGE) break;
      from += PAGE;
    }
    return all;
  }

  function getSchemaError() {
    return schemaMissingMsg;
  }

  NS.db = {
    getCached,
    clearCache,
    ensureLoaded,
    saveLedger,
    upsertScenes,
    deleteScene,
    clearRoomMemory,
    fetchAllChatMessages,
    getSchemaError
  };
})();
