/* 우주서재 (ujoo_memory) - src/correct.js
   하단 빠른 수정 입력창 ("틀렸거나 빠진 게 있으면 알려 주세요")
   자연어 지시를 분석해 기존 장부·인물 정보·장면 카드를 즉시 추가/수정/삭제/해결 처리 */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  const CORRECT_PROMPT = `너는 장기 롤플레이의 기억 수정 관리자야.
사용자가 틀렸거나 빠진 정보를 자연어로 알려주면, 현재 저장된 [진행 중인 일(threads)], [인물 정보(facts)], [지난 이야기(scenes)]를 확인해 정확한 수정 패치를 JSON 객체 하나로만 출력해.

출력 JSON 형식:
{
  "add_relations": [{ "a": "인물A", "b": "인물B", "dir": "two|one", "label": "관계 설명" }],
  "update_relations": [{ "id": "기존 relation id", "a": "...", "b": "...", "dir": "two|one", "label": "..." }],
  "delete_relation_ids": ["삭제할 relation id"],
  "add_facts": [{ "who": "메인 캐릭터명 또는 페르소나명", "text": "새로 추가할 개인 사실" }],
  "update_facts": [{ "id": "기존 fact id", "who": "수정할 인물명", "text": "수정된 사실 문장" }],
  "delete_fact_ids": ["삭제할 fact id"],
  "add_threads": [{ "kind": "promise|emotion|secret|pending|state", "title": "제목", "detail": "내용", "deadline": "기한/조건(선택)", "aware": ["아는 인물(선택)"], "unaware": ["모르는 인물(선택)"] }],
  "update_threads": [{ "id": "기존 thread id", "kind": "...", "title": "...", "detail": "...", "deadline": "...", "aware": ["..."], "unaware": ["..."], "status": "open|resolved" }],
  "resolve_thread_ids": ["끝났다고 한 thread id"],
  "delete_thread_ids": ["삭제할 thread id"],
  "update_scenes": [{ "scene_id": "기존 scene_id", "title": "...", "time_label": "...", "place": "...", "summary": "...", "events": ["..."], "keywords": ["..."] }],
  "add_scenes": [{ "title": "빠진 지난 사건 제목", "time_label": "", "place": "", "summary": "요약", "events": [], "keywords": [] }],
  "message": "수정된 내용을 한 줄로 친절하게 요약 (예: '이도하 인물 정보 1건을 수정했어요.')"
}

문체(토큰 절약):
- 새로 쓰거나 고치는 기억 문구(text/title/detail/summary/events)는 불필요한 조사·어미(~했다/~이다)·수식어를 생략하고 명사·핵심어·기호(·, →)로 간결하게 작성해.

규칙:
- 꼭 필요한 항목만 채우고, 나머지는 빈 배열([])로 둬.
- 기존 정보 중 잘못된 문구가 있으면 새로 중복 추가하지 말고 update_facts / update_threads / update_scenes로 해당 ID를 직접 수정해.
- 지시에 없는 기존 내용을 임의로 삭제하거나 지어내지 마.
- 설명·인사말·마크다운 없이 JSON 객체 하나만 출력해.`;

  async function applyCorrection({ instruction, chara, chatId, focusPerson }) {
    const rawText = String(instruction || "").trim();
    if (!rawText) throw new Error("수정하거나 추가할 내용을 입력해 주세요.");

    const entry = await NS.db.ensureLoaded(chatId);
    if (!entry || entry.error) throw new Error(entry?.error || "기억 데이터를 불러오지 못했어요.");

    const conn = NS.config.resolveConnection(entry.ledger.settings, chara);
    if (!conn || !conn.key) {
      throw new Error("먼저 [관리 → 설정]에서 AI 모델 연결(API Key 포함)을 선택해 주세요.");
    }

    const threadsJson = (entry.ledger.threads || []).slice(0, 60).map((t) => ({
      id: t.id, kind: t.kind, status: t.status, title: t.title, detail: t.detail, deadline: t.deadline || "", aware: t.aware || [], unaware: t.unaware || []
    }));
    const factsJson = (entry.ledger.facts || []).slice(0, 80).map((f) => ({
      id: f.id, who: f.who, text: f.text
    }));
    const relationsJson = (entry.ledger.settings?.relations || []).slice(0, 60);

    // 관련 장면 우선 선택 + 최근 장면 일부 포함
    const matchedScenes = NS.recall.fastRecall(entry.scenes, entry.ledger, [], rawText, { maxRecallScenes: 8, minRecallScore: 0.8 }).map((x) => x.scene);
    const recentScenes = (entry.scenes || []).slice(-6);
    const sceneMap = new Map();
    for (const s of [...matchedScenes, ...recentScenes]) {
      if (s?.scene_id) sceneMap.set(s.scene_id, s);
    }
    const scenesJson = [...sceneMap.values()].map((s) => ({
      scene_id: s.scene_id,
      title: s.title,
      time_label: s.time_label,
      place: s.place,
      summary: s.summary,
      events: s.events,
      keywords: s.keywords
    }));

    const focusLine = focusPerson && focusPerson !== "__all__"
      ? `현재 보고 있는 인물 필터: ${focusPerson}\n`
      : "";

    const out = await NS.core.callJsonWithFallback({
      connection: conn,
      messages: [
        { role: "system", content: CORRECT_PROMPT },
        {
          role: "user",
          content: `${focusLine}【사용자 수정 지시】\n${rawText}\n\n【현재 관계 (relations)】\n${JSON.stringify(relationsJson)}\n\n【현재 진행 중인 일 (threads)】\n${JSON.stringify(threadsJson)}\n\n【현재 인물 정보 (facts)】\n${JSON.stringify(factsJson)}\n\n【관련/최근 지난 이야기 (scenes)】\n${JSON.stringify(scenesJson)}`
        }
      ],
      maxTokens: 4000,
      temperature: 0.1
    });
    const patch = NS.core.extractJsonObject(out);
    const { genId, normalizeFact, normalizeThread, normalizeScene } = NS.core;

    let changed = 0;

    // 0) Relations
    let nextRelations = Array.isArray(entry.ledger.settings?.relations)
      ? entry.ledger.settings.relations.map((r) => ({ ...r }))
      : [];
    const delRelIds = new Set((Array.isArray(patch?.delete_relation_ids) ? patch.delete_relation_ids : []).map(String));
    if (delRelIds.size) {
      const before = nextRelations.length;
      nextRelations = nextRelations.filter((r) => !delRelIds.has(String(r.id)));
      changed += Math.max(0, before - nextRelations.length);
    }
    for (const ur of (Array.isArray(patch?.update_relations) ? patch.update_relations : [])) {
      const idx = nextRelations.findIndex((r) => String(r.id) === String(ur?.id));
      if (idx < 0) continue;
      const clean = NS.core.normalizeRelation({ ...nextRelations[idx], ...ur, id: nextRelations[idx].id });
      if (clean) { nextRelations[idx] = clean; changed++; }
    }
    for (const ar of (Array.isArray(patch?.add_relations) ? patch.add_relations : [])) {
      const clean = NS.core.normalizeRelation({ ...ar, id: genId("rl") });
      if (clean) { nextRelations.push(clean); changed++; }
    }

    // 1) Facts
    let nextFacts = [...(entry.ledger.facts || [])];
    const delFactIds = new Set((Array.isArray(patch?.delete_fact_ids) ? patch.delete_fact_ids : []).map(String));
    if (delFactIds.size) {
      const before = nextFacts.length;
      nextFacts = nextFacts.filter((f) => !delFactIds.has(String(f.id)));
      changed += Math.max(0, before - nextFacts.length);
    }
    for (const uf of (Array.isArray(patch?.update_facts) ? patch.update_facts : [])) {
      const idx = nextFacts.findIndex((f) => String(f.id) === String(uf?.id));
      if (idx < 0) continue;
      nextFacts[idx] = normalizeFact({
        ...nextFacts[idx],
        who: uf.who !== undefined ? uf.who : nextFacts[idx].who,
        text: uf.text !== undefined ? uf.text : nextFacts[idx].text,
        updatedAt: Date.now()
      });
      changed++;
    }
    for (const af of (Array.isArray(patch?.add_facts) ? patch.add_facts : [])) {
      const f = normalizeFact({
        id: genId("ft"),
        who: af?.who || (focusPerson && focusPerson !== "__all__" ? focusPerson : ""),
        text: typeof af === "string" ? af : af?.text
      });
      if (!f.text) continue;
      nextFacts.push(f);
      changed++;
    }

    // 2) Threads
    let nextThreads = [...(entry.ledger.threads || [])];
    const delThreadIds = new Set((Array.isArray(patch?.delete_thread_ids) ? patch.delete_thread_ids : []).map(String));
    if (delThreadIds.size) {
      const before = nextThreads.length;
      nextThreads = nextThreads.filter((t) => !delThreadIds.has(String(t.id)));
      changed += Math.max(0, before - nextThreads.length);
    }
    const resThreadIds = new Set((Array.isArray(patch?.resolve_thread_ids) ? patch.resolve_thread_ids : []).map(String));
    if (resThreadIds.size) {
      nextThreads = nextThreads.map((t) => {
        if (!resThreadIds.has(String(t.id))) return t;
        changed++;
        return { ...t, status: "resolved", updatedAt: Date.now() };
      });
    }
    for (const ut of (Array.isArray(patch?.update_threads) ? patch.update_threads : [])) {
      const idx = nextThreads.findIndex((t) => String(t.id) === String(ut?.id));
      if (idx < 0) continue;
      nextThreads[idx] = normalizeThread({
        ...nextThreads[idx],
        ...ut,
        id: nextThreads[idx].id,
        updatedAt: Date.now()
      });
      changed++;
    }
    for (const at of (Array.isArray(patch?.add_threads) ? patch.add_threads : [])) {
      const t = normalizeThread({ ...at, id: genId("th"), status: at?.status === "resolved" ? "resolved" : "open" });
      if (!t.title && !t.detail) continue;
      nextThreads.unshift(t);
      changed++;
    }

    // 3) Scenes
    const scenesToUpsert = [];
    for (const us of (Array.isArray(patch?.update_scenes) ? patch.update_scenes : [])) {
      const prev = (entry.scenes || []).find((s) => String(s.scene_id) === String(us?.scene_id));
      if (!prev) continue;
      scenesToUpsert.push(normalizeScene({
        ...prev,
        title: us.title !== undefined ? us.title : prev.title,
        time_label: us.time_label !== undefined ? us.time_label : prev.time_label,
        place: us.place !== undefined ? us.place : prev.place,
        summary: us.summary !== undefined ? us.summary : prev.summary,
        events: Array.isArray(us.events) ? us.events : prev.events,
        keywords: Array.isArray(us.keywords) ? us.keywords : prev.keywords,
        updated_at: new Date().toISOString()
      }));
      changed++;
    }
    for (const as of (Array.isArray(patch?.add_scenes) ? patch.add_scenes : [])) {
      if (!as || (!as.title && !as.summary)) continue;
      scenesToUpsert.push(normalizeScene({ ...as, scene_id: genId("sc"), source: "manual" }));
      changed++;
    }

    if (scenesToUpsert.length) {
      await NS.db.upsertScenes(chatId, scenesToUpsert);
    }
    await NS.db.saveLedger(chatId, {
      threads: nextThreads,
      facts: nextFacts,
      settings: { ...(entry.ledger.settings || {}), relations: nextRelations }
    });

    const summaryMsg = String(patch?.message || "").trim() || (changed > 0 ? `기억 ${changed}건을 반영했어요.` : "바꿀 내용을 찾지 못했어요.");
    return { changed, message: summaryMsg };
  }

  NS.correct = { applyCorrection };
})();
