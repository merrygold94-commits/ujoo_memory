/* 우주서재 (ujoo_memory) - src/recall.js
   비용·지연 0의 fastRecall (한국어 2글자 조각 + 영문 단어 IDF 가중치 + 미해결 장부 제목 보너스) */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  const STOPWORDS = new Set([
    "그냥", "정말", "진짜", "아주", "너무", "조금", "많이", "다시", "계속", "아직",
    "지금", "오늘", "어제", "내일", "여기", "저기", "거기", "우리", "너는", "나는",
    "했다", "한다", "있었", "없었", "같다", "같은", "되는", "된다", "하면", "하지",
    "아니", "그래", "그럼", "근데", "하지만", "그리고", "그래서", "때문", "정도",
    "the", "and", "for", "that", "this", "with", "from", "have", "were", "what", "when", "then"
  ]);

  function tokenize(text) {
    const out = new Set();
    const cleaned = String(text || "").toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ");
    const parts = cleaned.split(/\s+/).filter(Boolean);
    for (const part of parts) {
      if (/[가-힣]/.test(part)) {
        if (part.length < 2) continue;
        // 전체 어절 + 2글자 조각(조사 변화 대응)
        if (part.length <= 4 && !STOPWORDS.has(part)) out.add(part);
        for (let i = 0; i <= part.length - 2; i++) {
          const bi = part.slice(i, i + 2);
          if (!STOPWORDS.has(bi)) out.add(bi);
        }
      } else if (part.length >= 2 && !STOPWORDS.has(part)) {
        out.add(part);
      }
    }
    return out;
  }

  function wordWeight(w) {
    if (/^[a-z0-9]+$/.test(w) && w.length >= 3) return 2.0;
    if (/[가-힣]/.test(w) && w.length >= 3) return 1.5;
    return 1.0;
  }

  function sceneCorpus(scene) {
    return [
      scene.title,
      scene.time_label,
      scene.place,
      scene.summary,
      ...(Array.isArray(scene.events) ? scene.events : []),
      ...(Array.isArray(scene.keywords) ? scene.keywords : [])
    ].filter(Boolean).join(" ");
  }

  /**
   * 현재 대화 맥락과 가장 잘 맞는 과거 장면 카드를 IDF 가중치로 선택
   * @returns {Array<{ scene: object, score: number }>}
   */
  function fastRecall(scenes, ledger, recentMessages, currentText, options = {}) {
    const list = Array.isArray(scenes) ? scenes.filter(Boolean) : [];
    if (!list.length) return [];

    const maxPicks = Math.max(1, Math.min(6, Number(options.maxRecallScenes) || 3));
    const minScore = Number.isFinite(Number(options.minRecallScore)) ? Number(options.minRecallScore) : 2.6;

    // 최근 4개 메시지 + 방금 입력한 유저 메시지로 쿼리 구성
    const recentTail = (Array.isArray(recentMessages) ? recentMessages : [])
      .slice(-4)
      .map((m) => String(m?.text || m?.content || ""))
      .join(" ");
    const queryTokens = tokenize(`${recentTail} ${currentText || ""}`);
    if (!queryTokens.size) return [];

    const docBags = list.map((s) => tokenize(sceneCorpus(s)));
    const df = new Map();
    for (const bag of docBags) {
      for (const w of bag) df.set(w, (df.get(w) || 0) + 1);
    }

    const total = list.length;
    const scored = list.map((scene, i) => {
      let score = 0;
      const matched = [];
      const bag = docBags[i];
      for (const w of bag) {
        if (!queryTokens.has(w)) continue;
        const idf = Math.log((total + 1.5) / (df.get(w) || 1)) + 0.35;
        score += idf * wordWeight(w);
        if (matched.length < 6) matched.push(w);
      }
      // 키워드 태그에 정확히 걸리면 추가 가산점
      if (Array.isArray(scene.keywords)) {
        const lowerQuery = `${recentTail} ${currentText || ""}`.toLowerCase();
        for (const kw of scene.keywords) {
          const k = String(kw || "").trim().toLowerCase();
          if (k.length >= 2 && lowerQuery.includes(k)) {
            score += 2.2;
            if (!matched.includes(k)) matched.unshift(k);
          }
        }
      }
      return { scene, score, matched: matched.slice(0, 6) };
    });

    // 열려 있는 장부 항목 제목이 현재 대화에 등장하면 관련 장면에 가산점
    const openThreads = (Array.isArray(ledger?.threads) ? ledger.threads : []).filter((t) => t && t.status !== "resolved");
    for (const t of openThreads) {
      const tTokens = tokenize(t.title || "");
      const hitCount = [...tTokens].filter((w) => queryTokens.has(w)).length;
      if (!hitCount) continue;
      for (const row of scored) {
        const sTokens = tokenize(`${row.scene.title} ${row.scene.summary}`);
        const matchScene = [...tTokens].filter((w) => sTokens.has(w)).length;
        if (matchScene >= 1) {
          row.score += Math.min(2.5, hitCount * 0.9);
          if (t.title && !row.matched.includes(`장부:${t.title.slice(0, 10)}`)) {
            row.matched.push(`장부:${t.title.slice(0, 10)}`);
          }
        }
      }
    }

    return scored
      .filter((x) => x.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxPicks);
  }

  /** 현재 대화와 맞물리는 부가 기억(장소·물건·트래커·인물 수첩) — 모두 맨 뒤(memory_recall)에 넣어 캐시 보존 */
  function collectRecallExtras(settings, recentMessages, currentText) {
    const s = settings || {};
    const tail = (Array.isArray(recentMessages) ? recentMessages : [])
      .slice(-6)
      .map((m) => String(m?.text || m?.content || ""))
      .join(" ");
    const haystack = `${tail} ${currentText || ""}`.toLowerCase();

    const trackers = Array.isArray(s.trackers) ? s.trackers.slice(0, 10) : [];
    const places = (Array.isArray(s.places) ? s.places : []).filter((p) => {
      const name = String(p?.name || "").trim().toLowerCase();
      return name.length >= 2 && haystack.includes(name);
    }).slice(0, 4);
    const keepsakes = (Array.isArray(s.keepsakes) ? s.keepsakes : []).filter((k) => {
      const name = String(k?.name || "").trim().toLowerCase();
      return name.length >= 2 && haystack.includes(name);
    }).slice(0, 4);
    const notebook = (Array.isArray(s.notebook) ? s.notebook : []).filter((n) => {
      const who = String(n?.who || "").trim().toLowerCase();
      return who.length >= 2 && haystack.includes(who);
    }).slice(0, 8);
    return { trackers, places, keepsakes, notebook };
  }

  /** AI 기반 회상 (선택 ON/OFF): 목차(챕터+장면)에서 저렴한 모델이 직접 장면 ID를 선택, 실패 시 fastRecall 폴백 */
  async function modelRecall(scenes, ledger, recentMessages, currentText, options = {}) {
    const list = Array.isArray(scenes) ? scenes.filter(Boolean) : [];
    if (!list.length) return [];
    const maxPicks = Math.max(1, Math.min(6, Number(options.maxRecallScenes) || 3));
    const conn = options.connection;
    if (!conn || !conn.key) {
      return fastRecall(list, ledger, recentMessages, currentText, options);
    }

    const chapters = Array.isArray(ledger?.settings?.chapters) ? ledger.settings.chapters : [];
    const chapterOf = new Map();
    for (const c of chapters) for (const sid of (c.scene_ids || [])) chapterOf.set(sid, c);

    const tocLines = [];
    let lastCh = null;
    for (const s of list) {
      const ch = chapterOf.get(s.scene_id) || null;
      if (ch && ch !== lastCh) {
        tocLines.push(`## ${ch.id} ${ch.title}: ${ch.summary}`);
        lastCh = ch;
      }
      tocLines.push(`${s.scene_id} | ${[s.time_label, s.place].filter(Boolean).join("·")} | ${s.title}: ${String(s.summary || "").slice(0, 90)}`);
    }
    const toc = tocLines.join("\n").slice(-24000);
    const recentTxt = (Array.isArray(recentMessages) ? recentMessages : [])
      .slice(-4)
      .map((m) => `${m.role === "user" ? "사용자" : "캐릭터"}: ${String(m.text || "").slice(-400)}`)
      .join("\n");

    try {
      const raw = await NS.core.callJsonWithFallback({
        connection: conn,
        messages: [
          {
            role: "system",
            content: `장기 롤플레이 기억 관리자. 목차에서 지금 대화에 꼭 필요한 과거 장면만 최대 ${maxPicks}개 골라 JSON으로 출력해.\n형식: {"recall":[{"scene_id":"...","why":"짧은 이유"}]}\n필요 없으면 {"recall":[]}. 설명 없이 JSON만 출력.`
          },
          {
            role: "user",
            content: `【장면 목차】\n${toc}\n\n【최근 대화】\n${recentTxt}\n\n【방금 입력】\n${String(currentText || "").slice(-800)}`
          }
        ],
        maxTokens: 600,
        temperature: 0.1,
        retries: 0
      });
      const parsed = NS.core.extractJsonObject(raw);
      const arr = Array.isArray(parsed?.recall) ? parsed.recall : [];
      const byId = new Map(list.map((s) => [s.scene_id, s]));
      const out = [];
      for (const r of arr) {
        const sid = String(r?.scene_id || r?.scene || "").trim();
        const sc = byId.get(sid);
        if (!sc || out.some((x) => x.scene.scene_id === sid)) continue;
        out.push({ scene: sc, score: 10, matched: [String(r?.why || "AI 선택").slice(0, 20)] });
        if (out.length >= maxPicks) break;
      }
      return out;
    } catch (err) {
      console.warn("[UjooMemory] modelRecall 실패 → fastRecall 폴백:", err?.message || err);
      return fastRecall(list, ledger, recentMessages, currentText, options);
    }
  }

  /** 임베딩 의미 검색 (vectorRecall) — 후보 부족·오류 시 fastRecall 폴백 */
  async function vectorRecall(scenes, ledger, recentMessages, currentText, options = {}) {
    const list = Array.isArray(scenes) ? scenes.filter(Boolean) : [];
    if (!list.length) return [];
    const maxPicks = Math.max(1, Math.min(6, Number(options.maxRecallScenes) || 3));
    const tail = (Array.isArray(recentMessages) ? recentMessages : [])
      .slice(-4)
      .map((m) => String(m?.text || m?.content || "").slice(-350))
      .join(" ");
    const queryText = `${tail} ${String(currentText || "").slice(-600)}`.trim();
    if (!queryText || !NS.vectors?.searchSimilar) {
      return fastRecall(list, ledger, recentMessages, currentText, options);
    }
    try {
      const hits = await NS.vectors.searchSimilar({
        chatId: options.chatId || ledger?.chat_id,
        scenes: list,
        queryText,
        settings: options,
        chara: options.chara,
        limit: options.candidateLimit || maxPicks,
        minScore: Number.isFinite(Number(options.minEmbedScore)) ? Number(options.minEmbedScore) : 0.25
      });
      if (hits.length) return hits;
    } catch (err) {
      console.warn("[UjooMemory] vectorRecall 실패 → fastRecall 폴백:", err?.message || err);
    }
    return fastRecall(list, ledger, recentMessages, currentText, options);
  }

  /** 기억서재 최종형 (hybrid): 임베딩으로 상위 8~10개 후보 추출 → AI가 최종 maxRecallScenes개만 선택 */
  async function hybridRecall(scenes, ledger, recentMessages, currentText, options = {}) {
    const list = Array.isArray(scenes) ? scenes.filter(Boolean) : [];
    if (!list.length) return [];
    const maxPicks = Math.max(1, Math.min(6, Number(options.maxRecallScenes) || 3));
    const candidates = await vectorRecall(list, ledger, recentMessages, currentText, {
      ...options,
      candidateLimit: Math.max(8, maxPicks * 3)
    });
    if (!candidates.length) return [];
    if (candidates.length <= maxPicks) return candidates;
    const conn = options.connection;
    if (!conn || !conn.key) return candidates.slice(0, maxPicks);

    const candScenes = candidates.map((x) => x.scene);
    const chosen = await modelRecall(candScenes, ledger, recentMessages, currentText, {
      ...options,
      maxRecallScenes: maxPicks,
      connection: conn
    });
    return chosen.length ? chosen : candidates.slice(0, maxPicks);
  }

  NS.recall = { tokenize, fastRecall, modelRecall, vectorRecall, hybridRecall, collectRecallExtras };
})();
