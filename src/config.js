/* 우주서재 (ujoo_memory) - src/config.js
   공통 상수, 기본 설정, 장부 분류 라벨 */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  const KIND_LIST = ["promise", "emotion", "secret", "pending", "state"];
  const KIND_LABELS = {
    promise: "약속",
    emotion: "감정",
    secret: "비밀·단서",
    pending: "미해결 일",
    state: "현재 상태"
  };

  const DEFAULT_SETTINGS = {
    enabled: true,          // 이 채팅방에서 우주서재 사용
    windowTurns: 5,         // 최근 대화 창 크기 (턴 기준: 1턴 = 유저+AI 2메시지)
    foldThresholdTurns: 3,  // 자동 정리 최소 대기 (작은 창이면 자동으로 더 축소)
    maxRecallScenes: 3,     // 한 턴에 떠올릴 최대 장면 수
    minRecallScore: 2.6,    // fastRecall 최소 매칭 점수
    recallMode: "fast",     // "fast" | "embed" | "hybrid" | "model"
    embedConnectionId: "",  // 임베딩용 OpenRouter / Google AI Studio 연결 id (비우면 자동)
    embedModel: "",         // 비우면 공급자 기본값 (openai/text-embedding-3-small | gemini-embedding-001)
    modelId: "",            // 장면 접기·요약 분류에 사용할 db.connections[].id
    hiddenPeople: [],       // 상단 인물 목록에서 숨긴 이름들
    chapters: [],           // 오래된 장면을 묶은 챕터 목록
    relations: [],          // 인물 관계도 (단일 저장소 · 전체와 해당 인물 뷰에서 공유 조회)
    places: [],             // 장소 기억
    keepsakes: [],          // 소중한 물건
    trackers: [],           // 날짜·주기 트래커 (D-N, N일째)
    notebook: [],           // 인물 수첩
    dismissedConflicts: [], // 무시한 기억 충돌 키
    lastFoldedIndex: -1,    // 마지막으로 장면 접기 완료된 msg_index
    lastFoldedMsgId: "",    // 마지막으로 장면 접기 완료된 message_id
    lastFoldedAt: 0
  };

  const TABLES = {
    ledger: "user_memory_ledger",
    scenes: "user_memory_scenes"
  };

  function cleanList(raw, fn, max = 100) {
    return (Array.isArray(raw) ? raw : []).map(fn).filter(Boolean).slice(0, max);
  }

  function normalizeSettings(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    return {
      enabled: s.enabled !== false,
      windowTurns: Math.max(5, Math.min(200, Math.round(Number(s.windowTurns) || DEFAULT_SETTINGS.windowTurns))),
      foldThresholdTurns: Math.max(2, Math.min(50, Math.round(Number(s.foldThresholdTurns) || DEFAULT_SETTINGS.foldThresholdTurns))),
      maxRecallScenes: Math.max(1, Math.min(6, Math.round(Number(s.maxRecallScenes) || DEFAULT_SETTINGS.maxRecallScenes))),
      minRecallScore: Number.isFinite(Number(s.minRecallScore)) && Number(s.minRecallScore) > 0
        ? Number(s.minRecallScore)
        : DEFAULT_SETTINGS.minRecallScore,
      recallMode: ["fast", "embed", "hybrid", "model"].includes(s.recallMode) ? s.recallMode : "fast",
      embedConnectionId: String(s.embedConnectionId || ""),
      embedModel: String(s.embedModel || "").trim().slice(0, 100),
      modelId: String(s.modelId || ""),
      hiddenPeople: Array.isArray(s.hiddenPeople)
        ? [...new Set(s.hiddenPeople.map((v) => String(v || "").trim()).filter(Boolean))]
        : [],
      chapters: cleanList(s.chapters, (c) => {
        if (!c || typeof c !== "object") return null;
        const title = String(c.title || "").trim().slice(0, 80);
        const scene_ids = Array.isArray(c.scene_ids) ? [...new Set(c.scene_ids.map(String).filter(Boolean))] : [];
        if (!title || !scene_ids.length) return null;
        return {
          id: String(c.id || `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
          title,
          time_label: String(c.time_label || "").trim().slice(0, 80),
          summary: String(c.summary || "").trim().slice(0, 400),
          scene_ids
        };
      }, 60),
      relations: cleanList(s.relations, (r) => {
        if (!r || typeof r !== "object") return null;
        const a = String(r.a || "").trim().slice(0, 40);
        const b = String(r.b || "").trim().slice(0, 40);
        const label = String(r.label || "").trim().slice(0, 200);
        if (!a || !b || !label) return null;
        return {
          id: String(r.id || `rl_${Math.random().toString(36).slice(2, 8)}`),
          a,
          b,
          dir: r.dir === "one" ? "one" : "two",
          label
        };
      }, 80),
      places: cleanList(s.places, (p) => {
        if (!p || typeof p !== "object") return null;
        const name = String(p.name || "").trim().slice(0, 60);
        const detail = String(p.detail || "").trim().slice(0, 240);
        if (!name || !detail) return null;
        return { id: String(p.id || `pl_${Math.random().toString(36).slice(2, 8)}`), name, detail };
      }, 80),
      keepsakes: cleanList(s.keepsakes, (k) => {
        if (!k || typeof k !== "object") return null;
        const name = String(k.name || "").trim().slice(0, 60);
        const detail = String(k.detail || "").trim().slice(0, 240);
        if (!name && !detail) return null;
        return {
          id: String(k.id || `ks_${Math.random().toString(36).slice(2, 8)}`),
          name: name || detail.slice(0, 20),
          owner: String(k.owner || "").trim().slice(0, 40),
          detail
        };
      }, 80),
      trackers: cleanList(s.trackers, (t) => {
        if (!t || typeof t !== "object") return null;
        const label = String(t.label || "").trim().slice(0, 60);
        const value = String(t.value || "").trim().slice(0, 60);
        if (!label || !value) return null;
        return {
          id: String(t.id || `tk_${Math.random().toString(36).slice(2, 8)}`),
          label,
          value,
          date: String(t.date || "").trim().slice(0, 40),
          endDate: String(t.endDate || "").trim().slice(0, 40),
          state: ["auto", "expired", "active"].includes(t.state) ? t.state : "auto",
          kind: ["dday", "since", "cycle", "note"].includes(t.kind) ? t.kind : "note"
        };
      }, 40),
      notebook: cleanList(s.notebook, (n) => {
        if (!n || typeof n !== "object") return null;
        const who = String(n.who || "").trim().slice(0, 40);
        const text = String(n.text || "").trim().slice(0, 260);
        if (!who || !text) return null;
        return {
          id: String(n.id || `nb_${Math.random().toString(36).slice(2, 8)}`),
          who,
          text
        };
      }, 100),
      dismissedConflicts: Array.isArray(s.dismissedConflicts)
        ? [...new Set(s.dismissedConflicts.map(String).filter(Boolean))].slice(-200)
        : [],
      lastFoldedIndex: Number.isFinite(Number(s.lastFoldedIndex)) ? Number(s.lastFoldedIndex) : -1,
      lastFoldedMsgId: String(s.lastFoldedMsgId || ""),
      lastFoldedAt: Math.max(0, Number(s.lastFoldedAt) || 0)
    };
  }

  function findBestDefaultConnectionId() {
    const conns = getSelectableConnections();
    const usable = conns.filter((x) => x && x.key && x.model);
    const pool = usable.length ? usable : conns;
    if (!pool.length) return "";
    // 기본 모델: Gemini 3 Flash 우선
    const g3f = pool.find((x) => /gemini[\s_-]*3[\s_-]*flash/i.test(`${x.name || ""} ${x.model || ""}`));
    if (g3f) return g3f.id;
    return pool[0].id;
  }

  function resolveConnection(settings) {
    const conns = (typeof db !== "undefined" && Array.isArray(db.connections)) ? db.connections : [];
    if (settings?.modelId) {
      const picked = conns.find((x) => x && x.id === settings.modelId);
      if (picked) return picked;
    }
    const defId = findBestDefaultConnectionId();
    return defId ? conns.find((x) => x && x.id === defId) || null : null;
  }

  function getSelectableConnections() {
    const conns = (typeof db !== "undefined" && Array.isArray(db.connections)) ? db.connections : [];
    const supported = Array.isArray(window.__ujooSupportedProviders)
      ? window.__ujooSupportedProviders
      : ["OpenRouter", "Google AI Studio", "NanoGPT"];
    return conns.filter((x) => {
      if (!x || !x.model) return false;
      const p = String(x.provider || "").trim();
      return supported.includes(p) || Boolean(x.base && /^https?:\/\//i.test(String(x.base).trim()));
    });
  }

  NS.config = {
    KIND_LIST,
    KIND_LABELS,
    DEFAULT_SETTINGS,
    TABLES,
    normalizeSettings,
    findBestDefaultConnectionId,
    resolveConnection,
    getSelectableConnections
  };
})();
