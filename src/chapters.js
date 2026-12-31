/* 우주서재 (ujoo_memory) - src/chapters.js
   오래된 장면 카드들을 챕터(시기별 묶음)로 자동 압축해 관리·목차 검색을 가볍게 유지 */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  const CHAPTER_PROMPT = `너는 장기 롤플레이의 챕터 편집자야. 연속된 지난 장면 카드들을 한 챕터로 묶어 초압축 요약하고 JSON 객체 하나만 출력해.
출력 형식:
{
  "title": "챕터 제목 (20자 이내)",
  "time_label": "시작~끝 작중 날짜/기간 (모르면 빈 문자열)",
  "summary": "핵심 흐름·관계변화 1~3줄 (조사·어미 생략, · / → 기호로 압축)"
}
설명·마크다운 없이 JSON 객체 하나만 출력해.`;

  async function buildChapters({ chara, chatId, groupSize = 10, keepRecent = 6, onStatus }) {
    const entry = await NS.db.ensureLoaded(chatId);
    if (!entry || entry.error) throw new Error(entry?.error || "기억 데이터를 불러오지 못했어요.");
    const settings = entry.ledger.settings;
    const conn = NS.config.resolveConnection(settings, chara);
    if (!conn || !conn.key) {
      throw new Error("먼저 사용할 모델 연결(API Key 포함)을 선택해 주세요.");
    }

    const existingChapters = Array.isArray(settings.chapters) ? [...settings.chapters] : [];
    const groupedIds = new Set(existingChapters.flatMap((c) => c.scene_ids || []));
    const eligible = (entry.scenes || []).slice(0, Math.max(0, (entry.scenes || []).length - keepRecent))
      .filter((s) => s && !groupedIds.has(s.scene_id));

    if (eligible.length < Math.min(groupSize, 4)) {
      return { added: 0, reason: "not_enough", count: eligible.length };
    }

    let added = 0;
    for (let i = 0; i + Math.min(groupSize, 4) <= eligible.length; i += groupSize) {
      const batch = eligible.slice(i, i + groupSize);
      if (batch.length < 4 && i > 0) break;
      onStatus?.(`챕터 묶는 중… (${added + 1}번째 · 장면 ${batch.length}개)`);
      const text = batch.map((s, idx) =>
        `${idx + 1}. [${s.time_label || ""}${s.place ? ` · ${s.place}` : ""}] ${s.title}: ${s.summary}`
      ).join("\n");

      const raw = await NS.core.callJsonWithFallback({
        connection: conn,
        messages: [
          { role: "system", content: CHAPTER_PROMPT },
          { role: "user", content: text }
        ],
        maxTokens: 1500,
        temperature: 0.2
      });
      const parsed = NS.core.extractJsonObject(raw);
      existingChapters.push({
        id: NS.core.genId("chp"),
        title: String(parsed?.title || `${batch[0].title} 등`).trim().slice(0, 80),
        time_label: String(parsed?.time_label || [batch[0].time_label, batch[batch.length - 1].time_label].filter(Boolean).join(" ~ ")).trim().slice(0, 80),
        summary: String(parsed?.summary || "").trim().slice(0, 400),
        scene_ids: batch.map((s) => s.scene_id)
      });
      added++;
    }

    if (added > 0) {
      await NS.db.saveLedger(chatId, {
        ...entry.ledger,
        settings: NS.config.normalizeSettings({ ...settings, chapters: existingChapters })
      });
    }
    return { added, total: existingChapters.length };
  }

  async function deleteChapter(chatId, chapterId) {
    const entry = await NS.db.ensureLoaded(chatId);
    if (!entry) return;
    const nextChapters = (entry.ledger.settings.chapters || []).filter((c) => c.id !== chapterId);
    await NS.db.saveLedger(chatId, {
      ...entry.ledger,
      settings: NS.config.normalizeSettings({ ...entry.ledger.settings, chapters: nextChapters })
    });
  }

  NS.chapters = { buildChapters, deleteChapter };
})();
