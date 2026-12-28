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

  NS.recall = { tokenize, fastRecall };
})();
