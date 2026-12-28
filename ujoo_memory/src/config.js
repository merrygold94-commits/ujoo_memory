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
    windowTurns: 30,        // 최근 대화 창 크기 (턴 기준: 1턴 = 유저+AI 2메시지)
    foldThresholdTurns: 8,  // 창 밖에 이만큼(턴) 쌓이면 백그라운드 장면 접기 실행
    maxRecallScenes: 3,     // fastRecall로 한 턴에 떠올릴 최대 장면 수
    minRecallScore: 2.6,    // fastRecall 최소 매칭 점수
    modelId: "",            // 장면 접기·요약 분류에 사용할 db.connections[].id
    hiddenPeople: [],       // 상단 인물 목록에서 숨긴 이름들
    lastFoldedIndex: -1,    // 마지막으로 장면 접기 완료된 msg_index
    lastFoldedMsgId: "",    // 마지막으로 장면 접기 완료된 message_id
    lastFoldedAt: 0
  };

  const TABLES = {
    ledger: "user_memory_ledger",
    scenes: "user_memory_scenes"
  };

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
      modelId: String(s.modelId || ""),
      hiddenPeople: Array.isArray(s.hiddenPeople)
        ? [...new Set(s.hiddenPeople.map((v) => String(v || "").trim()).filter(Boolean))]
        : [],
      lastFoldedIndex: Number.isFinite(Number(s.lastFoldedIndex)) ? Number(s.lastFoldedIndex) : -1,
      lastFoldedMsgId: String(s.lastFoldedMsgId || ""),
      lastFoldedAt: Math.max(0, Number(s.lastFoldedAt) || 0)
    };
  }

  function findBestDefaultConnectionId(chara) {
    const conns = (typeof db !== "undefined" && Array.isArray(db.connections)) ? db.connections : [];
    const usable = conns.filter((x) => x && x.key && x.model);
    if (!usable.length) return "";
    // 1) 캐릭터 요약 모델에 설정된 연결 우선 (보통 Flash 등 저렴한 모델)
    const sumModel = chara?.summaryConfig?.model;
    if (sumModel && usable.some((x) => x.id === sumModel)) return sumModel;
    // 2) 이름이나 모델명에 flash / mini / lite / 26b가 포함된 저렴한 연결
    const cheap = usable.find((x) => /flash|mini|lite|haiku|26b|gemma/i.test(`${x.name || ""} ${x.model || ""}`));
    if (cheap) return cheap.id;
    return usable[0].id;
  }

  function resolveConnection(settings, chara) {
    const conns = (typeof db !== "undefined" && Array.isArray(db.connections)) ? db.connections : [];
    if (settings?.modelId) {
      const picked = conns.find((x) => x && x.id === settings.modelId);
      if (picked) return picked;
    }
    const autoId = findBestDefaultConnectionId(chara);
    return autoId ? conns.find((x) => x.id === autoId) || null : null;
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
