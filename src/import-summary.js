/* 우주서재 (ujoo_memory) - src/import-summary.js
   기존 요약/타임라인 텍스트 붙여넣기 → AI가 장면 카드(지나간 일) vs 미해결 장부(진행 중) 자동 분류 */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  const IMPORT_PROMPT = `너는 장기 롤플레이의 기억 정리 도우미야.
사용자가 붙여넣은 [기존 요약/타임라인]을 분석해서 아래 3가지로 정확히 분류하고 JSON 객체 하나만 출력해.

분류 기준:
1. scenes (장면 카드): 이미 지나간 사건, 해결된 일, 날짜/시간대별 에피소드 로그.
   - 날짜/시간대나 사건 흐름이 바뀔 때마다 자연스럽게 나눠서 장면 카드 여러 개로 만들어.
   - 각 장면에는 회상 검색에 걸릴 keywords(인물명, 장소, 물건, 핵심 사건어)를 3~8개 뽑아줘.
2. threads (미해결 장부): 아직 끝나지 않은 약속, 풀리지 않은 감정/갈등, 밝혀지지 않은 비밀·단서, 진행 중인 미해결 일, 현재 유지 중인 상태(부상·위장·위치 등).
   - 이미 해결된 일은 여기에 넣지 말고 scenes에만 넣어.
   - kind는 promise | emotion | secret | pending | state 중 하나.
3. relations (인물 관계): 인물 사이의 관계·호칭·태도·목격/인지 관계 (한 쌍당 1줄로 깔끔하게).
4. facts (개인 사실): 오직 메인 캐릭터 또는 페르소나 한 명에게만 해당하는 지속 개인 설정·습관·건강·성향·과거 (중복 제외).

출력 JSON 형식:
{
  "scenes": [
    {
      "title": "장면 제목 (25자 이내)",
      "time_label": "날짜/시간대 (있으면)",
      "place": "장소 (있으면)",
      "summary": "압축 요약 (핵심 인과·관계변화 중심, 조사·어미 생략)",
      "events": ["주요사건1", "주요사건2"],
      "quotes": [{ "by": "화자", "to": "청자", "text": "원문에 있는 결정적 대사(있을 때만)" }],
      "recollections": [{ "who": "인물명", "remembers": "full | partial | none", "text": "입장·기억 정도(특별할 때만)" }],
      "keywords": ["키워드1", "키워드2", "키워드3"]
    }
  ],
  "threads": [
    {
      "kind": "promise | emotion | secret | pending | state",
      "title": "짧은 핵심 제목 (조사 생략)",
      "detail": "현재 상태·미해결 내용 초압축 (조사·어미 생략)",
      "deadline": "기한/조건 (선택, 없으면 빈 문자열)",
      "aware": ["비밀·관계를 알고 있는 인물명 (선택)"],
      "unaware": ["비밀·사실 모르는 인물명 (선택)"]
    }
  ],
  "relations": [
    {
      "a": "인물A",
      "b": "인물B",
      "dir": "two | one",
      "label": "관계·호칭·태도 초압축"
    }
  ],
  "facts": [
    {
      "who": "메인 캐릭터명 또는 페르소나명",
      "text": "계속 유효한 개인 설정·습관·건강·성향 (조사·어미 생략)"
    }
  ]
}

문체(토큰 절약 필수):
- 조사(은/는/이/가/을/를/에/에서)·어미(~했다/~함/~이다)·불필요 수식어 생략.
- 명사·핵심 서술어 조합과 · / → 기호로 초압축 작성. (예: "이도하→차유건 연인·동거", "오후 2시 대본 리딩 옆자리 약속")
- 결정적 고백·약속·거짓말 원문만 짧은 따옴표로 유지 가능.

규칙:
- 원문에 없는 내용을 지어내지 마.
- 중복 금지: 사건은 scenes, 관계는 relations, 진행 중 약속/비밀/감정/상태는 threads, 개인 고유 사실만 facts에 넣어. (같은 내용을 여러 곳에 중복 저장하지 마!)
- secret/중요 사실(예: 비밀 연애·정체·거짓말)에서 특정 인물이 아는지/모르는지가 중요하면 aware(아는 사람)·unaware(모르는 사람) 배열에 명시해(메타 지식 방지).
- JSON 문자열 값 안에서는 큰따옴표(")를 쓰지 말고 작은따옴표(')나 「」를 사용해.
- 설명·인사말·마크다운 없이 JSON 객체 하나만 출력해.`;

  const LAST_RAW_KEY = "ujoo_mem_last_raw_import";
  const CHECKPOINT_KEY = "ujoo_mem_import_checkpoint";

  function textHash(str) {
    const s = String(str || "");
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${s.length}:${(h >>> 0).toString(36)}`;
  }

  function loadCheckpoint(rawText) {
    try {
      const saved = JSON.parse(localStorage.getItem(CHECKPOINT_KEY) || "null");
      if (!saved || saved.key !== textHash(rawText)) return null;
      return saved;
    } catch (_) {
      return null;
    }
  }

  function saveCheckpoint(cp) {
    try { localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(cp)); } catch (_) {}
  }

  function clearCheckpoint() {
    try { localStorage.removeItem(CHECKPOINT_KEY); } catch (_) {}
  }

  function getCheckpointInfo() {
    try {
      const saved = JSON.parse(localStorage.getItem(CHECKPOINT_KEY) || "null");
      if (!saved || !saved.totalChunks || !saved.doneCount) return null;
      return saved;
    } catch (_) {
      return null;
    }
  }

  function splitIntoChunks(text, maxChars = 9000) {
    const clean = String(text || "").trim();
    if (clean.length <= maxChars) return [clean];
    const lines = clean.split(/\r?\n/);
    const chunks = [];
    let cur = "";
    for (const line of lines) {
      if (cur && cur.length + line.length + 1 > maxChars) {
        chunks.push(cur.trim());
        cur = line;
      } else {
        cur = cur ? `${cur}\n${line}` : line;
      }
    }
    if (cur.trim()) chunks.push(cur.trim());
    return chunks;
  }

  function parseImportRaw(raw) {
    const parsed = NS.core.extractJsonObject(raw);
    const { genId, normalizeScene, normalizeThread, normalizeFact } = NS.core;
    const scenes = (Array.isArray(parsed?.scenes) ? parsed.scenes : [])
      .filter((s) => s && (s.title || s.summary))
      .map((s) => normalizeScene({ ...s, scene_id: genId("sc"), source: "import" }));
    const threads = (Array.isArray(parsed?.threads) ? parsed.threads : [])
      .filter((t) => t && (t.title || t.detail))
      .map((t) => normalizeThread({ ...t, id: genId("th"), status: "open" }));
    const facts = (Array.isArray(parsed?.facts) ? parsed.facts : [])
      .filter((f) => f && (typeof f === "string" ? f.trim() : f.text))
      .map((f) => normalizeFact(typeof f === "string" ? { text: f } : f));
    const relations = (Array.isArray(parsed?.relations) ? parsed.relations : [])
      .map((r) => NS.core.normalizeRelation?.(r))
      .filter(Boolean);
    return { scenes, threads, facts, relations, salvaged: Boolean(parsed?.__salvaged) };
  }

  function getSavedRawImport() {
    try { return localStorage.getItem(LAST_RAW_KEY) || ""; } catch (_) { return ""; }
  }

  function recoverLastImport() {
    const saved = getSavedRawImport();
    if (!saved) throw new Error("저장된 직전 AI 응답이 없습니다.");
    return parseImportRaw(saved);
  }

  async function analyzeSummaryText({ text, chara, settings, onStatus }) {
    const raw = String(text || "").trim();
    if (!raw) throw new Error("가져올 요약 내용을 붙여넣어 주세요.");
    const conn = NS.config.resolveConnection(settings, chara);
    if (!conn || !conn.key) {
      throw new Error("먼저 [관리] 상단에서 분석에 사용할 모델 연결(API Key 포함)을 선택해 주세요.");
    }

    const chunks = splitIntoChunks(raw, 9000);
    const key = textHash(raw);
    const existingCp = loadCheckpoint(raw);

    let startIndex = 0;
    const allScenes = [];
    const allThreads = [];
    const allFacts = [];
    const allRelations = [];
    let anySalvaged = false;

    if (existingCp && existingCp.totalChunks === chunks.length && existingCp.doneCount > 0 && existingCp.doneCount < chunks.length) {
      startIndex = existingCp.doneCount;
      allScenes.push(...(existingCp.scenes || []));
      allThreads.push(...(existingCp.threads || []));
      allFacts.push(...(existingCp.facts || []));
      allRelations.push(...(existingCp.relations || []));
      anySalvaged = Boolean(existingCp.salvaged);
    }

    for (let i = startIndex; i < chunks.length; i++) {
      onStatus?.(chunks.length > 1
        ? `요약 분할 분석 중… (${i + 1}/${chunks.length})`
        : "AI가 요약 내용을 분석 중이에요…");

      const partLabel = chunks.length > 1 ? ` (파트 ${i + 1}/${chunks.length})` : "";
      const output = await NS.core.callJsonWithFallback({
        connection: conn,
        messages: [
          { role: "system", content: IMPORT_PROMPT },
          {
            role: "user",
            content: `【캐릭터: ${chara?.name || "캐릭터"}】\n【기존 요약 / 타임라인${partLabel}】\n${chunks[i]}`
          }
        ],
        maxTokens: 16384,
        temperature: 0.15,
        retries: 1
      });

      try { localStorage.setItem(LAST_RAW_KEY, output); } catch (_) {}

      const res = parseImportRaw(output);
      if (res.salvaged) anySalvaged = true;
      allScenes.push(...res.scenes);
      allThreads.push(...res.threads);
      allFacts.push(...res.facts);
      allRelations.push(...(res.relations || []));

      // 각 조각이 끝날 때마다 즉시 체크포인트 저장 (다음 조각 실패 시 처음부터 다시 돌리지 않음!)
      saveCheckpoint({
        key,
        totalChunks: chunks.length,
        doneCount: i + 1,
        scenes: allScenes,
        threads: allThreads,
        facts: allFacts,
        relations: allRelations,
        salvaged: anySalvaged,
        updatedAt: Date.now()
      });
    }

    // 전체 완료 → 체크포인트 비움
    clearCheckpoint();

    // 중복 장부·사실 정리
    const dedupThreads = [];
    const tSeen = new Set();
    for (const t of allThreads) {
      const k = t.title.toLowerCase().trim();
      if (k && tSeen.has(k)) continue;
      if (k) tSeen.add(k);
      dedupThreads.push(t);
    }
    const dedupFacts = [];
    const fSeen = new Set();
    for (const f of allFacts) {
      const k = f.text.toLowerCase().trim();
      if (!k || fSeen.has(k)) continue;
      fSeen.add(k);
      dedupFacts.push(f);
    }
    const relMap = new Map();
    for (const r of allRelations) {
      if (!r || !r.a || !r.b || !r.label) continue;
      const a = r.a.toLowerCase().trim();
      const b = r.b.toLowerCase().trim();
      const key = r.dir === "one" ? `1:${a}->${b}` : `2:${[a, b].sort().join("<->")}`;
      relMap.set(key, r);
    }

    return { scenes: allScenes, threads: dedupThreads, facts: dedupFacts, relations: [...relMap.values()], salvaged: anySalvaged, chunks: chunks.length };
  }

  async function commitImportedData(chatId, analyzed, { markCurrentFolded = false } = {}) {
    const entry = await NS.db.ensureLoaded(chatId);
    if (!entry) throw new Error("기억 데이터를 불러오지 못했습니다.");

    const scenes = Array.isArray(analyzed?.scenes) ? analyzed.scenes : [];
    const threads = Array.isArray(analyzed?.threads) ? analyzed.threads : [];
    const facts = Array.isArray(analyzed?.facts) ? analyzed.facts : [];
    const relations = Array.isArray(analyzed?.relations) ? analyzed.relations : [];

    if (scenes.length) {
      await NS.db.upsertScenes(chatId, scenes);
    }

    const nextThreads = [...(entry.ledger.threads || [])];
    const openKeys = new Set(nextThreads.filter((t) => t.status !== "resolved").map((t) => t.title.toLowerCase().trim()));
    let addedThreads = 0;
    for (const t of threads) {
      const key = t.title.toLowerCase().trim();
      if (key && openKeys.has(key)) continue;
      nextThreads.push(t);
      if (key) openKeys.add(key);
      addedThreads++;
    }

    const nextFacts = [...(entry.ledger.facts || [])];
    const factKeys = new Set(nextFacts.map((f) => f.text.toLowerCase().trim()));
    let addedFacts = 0;
    for (const f of facts) {
      const key = f.text.toLowerCase().trim();
      if (!key || factKeys.has(key)) continue;
      nextFacts.push(f);
      factKeys.add(key);
      addedFacts++;
    }

    const nextSettings = { ...entry.ledger.settings };
    if (relations.length) {
      const relKey = (r) => {
        const a = String(r.a || "").toLowerCase().trim();
        const b = String(r.b || "").toLowerCase().trim();
        return r.dir === "one" ? `1:${a}->${b}` : `2:${[a, b].sort().join("<->")}`;
      };
      const curRels = Array.isArray(nextSettings.relations) ? nextSettings.relations.map((r) => ({ ...r })) : [];
      for (const nr of relations) {
        const clean = NS.core.normalizeRelation?.(nr);
        if (!clean) continue;
        const k = relKey(clean);
        const idx = curRels.findIndex((x) => relKey(x) === k);
        if (idx >= 0) curRels[idx] = { ...curRels[idx], ...clean, id: curRels[idx].id };
        else curRels.push(clean);
      }
      nextSettings.relations = curRels;
    }
    if (markCurrentFolded) {
      const allMsgs = await NS.db.fetchAllChatMessages(chatId);
      const windowMsgs = Math.max(10, Number(nextSettings.windowTurns || 30) * 2);
      const foldLine = Math.max(0, allMsgs.length - windowMsgs);
      if (foldLine > 0) {
        const lastMsg = allMsgs[foldLine - 1];
        nextSettings.lastFoldedIndex = Number.isFinite(lastMsg._msgIndex) ? lastMsg._msgIndex : foldLine - 1;
        nextSettings.lastFoldedMsgId = String(lastMsg.id || "");
        nextSettings.lastFoldedAt = Date.now();
      }
    }

    await NS.db.saveLedger(chatId, {
      threads: nextThreads,
      facts: nextFacts,
      settings: nextSettings
    });

    return { addedScenes: scenes.length, addedThreads, addedFacts, addedRelations: relations.length };
  }

  NS.importer = { analyzeSummaryText, commitImportedData, getSavedRawImport, recoverLastImport, getCheckpointInfo, clearCheckpoint };
})();
