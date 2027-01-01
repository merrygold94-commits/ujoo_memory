/* 우주서재 (ujoo_memory) - src/vectors.js
   장면 카드 임베딩(의미 검색) 모듈
   - OpenRouter / Google AI Studio 브라우저 직접 호출 (API 키 그대로 재사용)
   - Supabase user_memory_vectors 테이블 저장 (jsonb float 배열, 추가 확장 불필요)
   - 코사인 유사도 고속 검색 + 기존 장면 일괄 색인(진행률/중지) */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});
  const TABLE = "user_memory_vectors";

  // chatId -> { loaded, map: Map<scene_id, { model, embedding: number[], hash }> }
  const cache = new Map();
  const stopRequests = new Set();
  const indexingChats = new Set();

  function getSB() {
    const api = window.__ujooSB;
    if (!api || typeof api.getClient !== "function") {
      throw new Error("Supabase 클라이언트를 찾을 수 없습니다.");
    }
    const user = api.getUser?.();
    if (!user?.id) throw new Error("로그인 후 사용할 수 있습니다.");
    return { sb: api.getClient(), userId: user.id };
  }

  function isMissingTable(error) {
    if (!error) return false;
    const code = String(error.code || "");
    const msg = String(error.message || "");
    return code === "PGRST205" || code === "42P01" || /user_memory_vectors.*does not exist|could not find the table/i.test(msg);
  }

  function hashText(str) {
    const s = String(str || "");
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${s.length}:${(h >>> 0).toString(36)}`;
  }

  function buildSceneText(scene) {
    if (!scene) return "";
    const parts = [
      scene.title,
      [scene.time_label, scene.place].filter(Boolean).join(" "),
      scene.summary,
      ...(Array.isArray(scene.events) ? scene.events.slice(0, 8) : []),
      ...(Array.isArray(scene.quotes) ? scene.quotes.slice(0, 4).map((q) => q?.text || "") : []),
      ...(Array.isArray(scene.keywords) ? scene.keywords.slice(0, 12) : [])
    ].map((x) => String(x || "").trim()).filter(Boolean);
    return parts.join(" · ").slice(0, 2000);
  }

  function resolveEmbedConnection(settings) {
    const conns = (typeof db !== "undefined" && Array.isArray(db.connections)) ? db.connections : [];
    const usable = conns.filter((c) => c && c.key && ["OpenRouter", "Google AI Studio"].includes(String(c.provider || "").trim()));
    if (!usable.length) return null;
    if (settings?.embedConnectionId) {
      const picked = usable.find((c) => c.id === settings.embedConnectionId);
      if (picked) return picked;
    }
    const g3f = usable.find((c) => /gemini[\s_-]*3[\s_-]*flash/i.test(`${c.name || ""} ${c.model || ""}`));
    if (g3f) return g3f;
    return usable[0];
  }

  function defaultEmbedModel(provider) {
    return String(provider || "").trim() === "Google AI Studio"
      ? "gemini-embedding-001"
      : "qwen/qwen3-embedding-8b";
  }

  function resolveEmbedModel(settings, conn) {
    const custom = String(settings?.embedModel || "").trim();
    if (custom) return custom.replace(/^models\//i, "");
    return defaultEmbedModel(conn?.provider);
  }

  /** 숫자 배열을 소수점 4자리로 반올림해 jsonb 저장 용량 절반 이상 절감 */
  function roundVector(vec) {
    return Array.from(vec || [], (n) => Math.round(Number(n) * 10000) / 10000);
  }

  function cosineSimilarity(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length) return 0;
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      const x = a[i], y = b[i];
      dot += x * y;
      na += x * x;
      nb += y * y;
    }
    const denom = Math.sqrt(na) * Math.sqrt(nb);
    return denom > 0 ? dot / denom : 0;
  }

  function buildEmbedRequest({ connection, model, texts }) {
    const provider = String(connection?.provider || "OpenRouter").trim();
    const key = String(connection?.key || "").trim();
    const cleanModel = String(model || defaultEmbedModel(provider)).trim().replace(/^models\//i, "");
    if (!key) throw new Error("임베딩용 연결에 API Key가 없습니다.");
    if (provider === "Google AI Studio") {
      const requests = texts.map((text) => {
        const req = {
          model: `models/${cleanModel}`,
          content: { parts: [{ text: String(text || "").slice(0, 2000) }] }
        };
        if (/gemini-embedding/i.test(cleanModel)) req.outputDimensionality = 768;
        return req;
      });
      return {
        provider,
        model: cleanModel,
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:batchEmbedContents`,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key
        },
        body: { requests }
      };
    }
    if (provider === "OpenRouter") {
      const body = {
        model: cleanModel,
        input: texts.map((t) => String(t || "").slice(0, 2000))
      };
      // Qwen3-Embedding 기본 4096차원은 jsonb 저장 용량이 크므로 1024차원으로 축소 (MRL 지원)
      if (/qwen3-embedding/i.test(cleanModel)) {
        body.dimensions = 1024;
      }
      return {
        provider,
        model: cleanModel,
        url: "https://openrouter.ai/api/v1/embeddings",
        headers: {
          "Authorization": `Bearer ${key}`,
          "Content-Type": "application/json",
          "HTTP-Referer": (typeof window !== "undefined" && window.location?.origin) || "",
          "X-Title": "UjooChat"
        },
        body
      };
    }
    throw new Error(`임베딩을 지원하지 않는 공급자입니다: ${provider} (OpenRouter 또는 Google AI Studio 선택)`);
  }

  async function embedTexts({ connection, model, texts }) {
    const cleanTexts = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t || "").trim() || " ");
    if (!cleanTexts.length) return [];
    const req = buildEmbedRequest({ connection, model, texts: cleanTexts });
    const res = await fetch(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify(req.body)
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`${req.provider} 임베딩 실패 (${res.status}): ${detail.slice(0, 400)}`);
    }
    const data = await res.json();
    if (req.provider === "Google AI Studio") {
      const list = Array.isArray(data?.embeddings) ? data.embeddings : [];
      return list.map((x) => roundVector(x?.values || []));
    }
    const list = Array.isArray(data?.data) ? data.data.slice().sort((a, b) => (a.index || 0) - (b.index || 0)) : [];
    return list.map((x) => roundVector(x?.embedding || []));
  }

  function getEntry(chatId) {
    const key = String(chatId || "");
    if (!cache.has(key)) cache.set(key, { loaded: false, missingTable: false, map: new Map() });
    return cache.get(key);
  }

  function clearCache() {
    cache.clear();
  }

  async function ensureLoaded(chatId, { force = false } = {}) {
    if (!chatId) return null;
    const entry = getEntry(chatId);
    if (entry.loaded && !force) return entry;
    try {
      const { sb, userId } = getSB();
      const map = new Map();
      const PAGE = 200;
      let from = 0;
      while (true) {
        const { data, error } = await sb
          .from(TABLE)
          .select("scene_id, model, text_hash, embedding")
          .eq("user_id", userId)
          .eq("chat_id", String(chatId))
          .range(from, from + PAGE - 1);
        if (error) {
          if (isMissingTable(error)) {
            entry.missingTable = true;
            entry.loaded = true;
            return entry;
          }
          throw error;
        }
        if (!Array.isArray(data) || !data.length) break;
        for (const row of data) {
          if (!row?.scene_id || !Array.isArray(row.embedding)) continue;
          map.set(String(row.scene_id), {
            model: String(row.model || ""),
            hash: String(row.text_hash || ""),
            embedding: row.embedding
          });
        }
        if (data.length < PAGE) break;
        from += PAGE;
      }
      entry.map = map;
      entry.missingTable = false;
      entry.loaded = true;
    } catch (err) {
      console.warn("[UjooMemory] 벡터 불러오기 실패:", err?.message || err);
    }
    return entry;
  }

  async function embedAndSaveScenes({ chatId, scenes, settings, chara, force = false, onStatus }) {
    const list = (Array.isArray(scenes) ? scenes : [scenes]).filter((s) => s && s.scene_id);
    if (!list.length) return { embedded: 0, skipped: 0 };
    const conn = resolveEmbedConnection(settings, chara);
    if (!conn) throw new Error("임베딩에 쓸 OpenRouter 또는 Google AI Studio 연결(API Key 포함)이 필요합니다.");
    const model = resolveEmbedModel(settings, conn);
    const vEntry = await ensureLoaded(chatId);
    if (vEntry?.missingTable) {
      throw new Error("Supabase에 user_memory_vectors 테이블이 없습니다. 최신 schema.sql을 실행해 주세요.");
    }

    const targets = [];
    for (const sc of list) {
      const text = buildSceneText(sc);
      if (!text) continue;
      const hash = hashText(text);
      const prev = vEntry.map.get(sc.scene_id);
      if (!force && prev && prev.model === model && prev.hash === hash && prev.embedding?.length) continue;
      targets.push({ scene: sc, text, hash });
    }
    if (!targets.length) return { embedded: 0, skipped: list.length };

    const { sb, userId } = getSB();
    const BATCH = 20;
    let embedded = 0;
    let stopped = false;
    stopRequests.delete(String(chatId));
    indexingChats.add(String(chatId));

    try {
      for (let i = 0; i < targets.length; i += BATCH) {
        if (stopRequests.has(String(chatId))) {
          stopped = true;
          break;
        }
        const chunk = targets.slice(i, i + BATCH);
        onStatus?.(`장면 임베딩 색인 중… (${i + chunk.length}/${targets.length})`);
        const vectors = await embedTexts({ connection: conn, model, texts: chunk.map((x) => x.text) });
        const rows = [];
        for (let j = 0; j < chunk.length; j++) {
          const vec = vectors[j];
          if (!Array.isArray(vec) || !vec.length) continue;
          rows.push({
            user_id: userId,
            chat_id: String(chatId),
            scene_id: chunk[j].scene.scene_id,
            model,
            text_hash: chunk[j].hash,
            embedding: vec
          });
        }
        if (rows.length) {
          const { error } = await sb.from(TABLE).upsert(rows, { onConflict: "user_id,chat_id,scene_id" });
          if (error) {
            if (isMissingTable(error)) {
              vEntry.missingTable = true;
              throw new Error("Supabase에 user_memory_vectors 테이블이 없습니다. 최신 schema.sql을 실행해 주세요.");
            }
            throw new Error(`임베딩 저장 실패: ${error.message}`);
          }
          for (const r of rows) {
            vEntry.map.set(r.scene_id, { model: r.model, hash: r.text_hash, embedding: r.embedding });
          }
          embedded += rows.length;
        }
      }
    } finally {
      indexingChats.delete(String(chatId));
      stopRequests.delete(String(chatId));
    }
    return { embedded, skipped: list.length - targets.length, stopped, model };
  }

  async function deleteVector(chatId, sceneId) {
    try {
      const vEntry = getEntry(chatId);
      vEntry.map.delete(String(sceneId));
      if (vEntry.missingTable) return;
      const { sb, userId } = getSB();
      await sb.from(TABLE).delete().eq("user_id", userId).eq("chat_id", String(chatId)).eq("scene_id", String(sceneId));
    } catch (_) {}
  }

  async function clearChatVectors(chatId) {
    try {
      const vEntry = getEntry(chatId);
      vEntry.map.clear();
      if (vEntry.missingTable) return;
      const { sb, userId } = getSB();
      await sb.from(TABLE).delete().eq("user_id", userId).eq("chat_id", String(chatId));
    } catch (_) {}
  }

  function requestStop(chatId) {
    if (chatId) stopRequests.add(String(chatId));
  }

  function isIndexing(chatId) {
    return indexingChats.has(String(chatId || ""));
  }

  function getStats(chatId, scenes, settings, chara) {
    const vEntry = cache.get(String(chatId || ""));
    const total = Array.isArray(scenes) ? scenes.length : 0;
    const conn = resolveEmbedConnection(settings, chara);
    const model = conn ? resolveEmbedModel(settings, conn) : "";
    let indexed = 0;
    if (vEntry?.map && total) {
      for (const s of scenes) {
        const v = vEntry.map.get(s.scene_id);
        if (v && Array.isArray(v.embedding) && v.embedding.length && (!model || v.model === model)) indexed++;
      }
    }
    return { total, indexed, model, missingTable: Boolean(vEntry?.missingTable), hasConnection: Boolean(conn) };
  }

  /** 질문 텍스트를 임베딩해 코사인 유사도 상위 장면 반환 */
  async function searchSimilar({ chatId, scenes, queryText, settings, chara, limit = 8, minScore = 0.28 }) {
    const list = Array.isArray(scenes) ? scenes.filter(Boolean) : [];
    const q = String(queryText || "").trim();
    if (!list.length || !q) return [];
    const conn = resolveEmbedConnection(settings, chara);
    if (!conn) return [];
    const model = resolveEmbedModel(settings, conn);
    const vEntry = await ensureLoaded(chatId);
    if (!vEntry || vEntry.missingTable || !vEntry.map.size) return [];

    const [qVec] = await embedTexts({ connection: conn, model, texts: [q] });
    if (!Array.isArray(qVec) || !qVec.length) return [];

    const scored = [];
    for (const sc of list) {
      const rec = vEntry.map.get(sc.scene_id);
      if (!rec || !Array.isArray(rec.embedding) || rec.embedding.length !== qVec.length) continue;
      const score = cosineSimilarity(qVec, rec.embedding);
      if (score >= minScore) {
        scored.push({ scene: sc, score, matched: [`유사도 ${(score * 100).toFixed(0)}%`] });
      }
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  NS.vectors = {
    TABLE,
    buildSceneText,
    buildEmbedRequest,
    cosineSimilarity,
    resolveEmbedConnection,
    resolveEmbedModel,
    defaultEmbedModel,
    embedTexts,
    ensureLoaded,
    embedAndSaveScenes,
    deleteVector,
    clearChatVectors,
    searchSimilar,
    getStats,
    requestStop,
    isIndexing,
    clearCache
  };
})();
