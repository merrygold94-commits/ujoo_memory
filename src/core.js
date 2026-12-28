/* 우주서재 (ujoo_memory) - src/core.js
   순수 데이터 정규화, ID 생성, JSON 파싱, 캐시 친화적 프롬프트 렌더러 */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  function genId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeThread(raw) {
    const kinds = NS.config.KIND_LIST;
    const t = raw && typeof raw === "object" ? raw : {};
    return {
      id: String(t.id || genId("th")),
      kind: kinds.includes(t.kind) ? t.kind : "pending",
      title: String(t.title || "").trim().slice(0, 140),
      detail: String(t.detail || "").trim().slice(0, 600),
      status: t.status === "resolved" ? "resolved" : "open",
      updatedAt: Number(t.updatedAt) || Date.now()
    };
  }

  function normalizeFact(raw) {
    if (typeof raw === "string") {
      return { id: genId("ft"), text: raw.trim().slice(0, 400), who: "", updatedAt: Date.now() };
    }
    const f = raw && typeof raw === "object" ? raw : {};
    return {
      id: String(f.id || genId("ft")),
      text: String(f.text || "").trim().slice(0, 400),
      who: String(f.who || "").trim().slice(0, 80),
      updatedAt: Number(f.updatedAt) || Date.now()
    };
  }

  function normalizeScene(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    const events = Array.isArray(s.events)
      ? s.events.map((e) => String(typeof e === "string" ? e : (e?.text || "")).trim()).filter(Boolean).slice(0, 10)
      : [];
    const keywords = Array.isArray(s.keywords)
      ? [...new Set(s.keywords.map((k) => String(k || "").trim()).filter(Boolean))].slice(0, 16)
      : [];
    return {
      scene_id: String(s.scene_id || s.id || genId("sc")),
      title: String(s.title || "제목 없는 장면").trim().slice(0, 120),
      summary: String(s.summary || "").trim().slice(0, 1200),
      time_label: String(s.time_label || s.time || "").trim().slice(0, 100),
      place: String(s.place || "").trim().slice(0, 100),
      events,
      keywords,
      start_index: s.start_index != null && Number.isFinite(Number(s.start_index)) ? Number(s.start_index) : null,
      end_index: s.end_index != null && Number.isFinite(Number(s.end_index)) ? Number(s.end_index) : null,
      source: ["auto", "manual", "import"].includes(s.source) ? s.source : "auto",
      created_at: s.created_at || new Date().toISOString(),
      updated_at: s.updated_at || new Date().toISOString()
    };
  }

  function emptyLedger(chatId) {
    return {
      chat_id: String(chatId || ""),
      threads: [],
      facts: [],
      settings: NS.config.normalizeSettings({})
    };
  }

  /** 고정 기억 (history 앞 주입 → 장면 접기 전까지 변하지 않아 캐시 유지에 유리) */
  function renderStableMemory(ledger) {
    if (!ledger || ledger.settings?.enabled === false) return "";
    const labels = NS.config.KIND_LABELS;
    const openThreads = (Array.isArray(ledger.threads) ? ledger.threads : []).filter((t) => t && t.status !== "resolved" && (t.title || t.detail));
    const facts = (Array.isArray(ledger.facts) ? ledger.facts : []).filter((f) => f && f.text);
    if (!openThreads.length && !facts.length) return "";

    const lines = [];
    if (openThreads.length) {
      lines.push("[아직 끝나지 않은 일 / 유지 중인 상태]");
      for (const t of openThreads) {
        const tag = labels[t.kind] || "메모";
        const body = [t.title, t.detail].filter(Boolean).join(" — ");
        lines.push(`- (${tag}) ${body}`);
      }
    }
    if (facts.length) {
      if (lines.length) lines.push("");
      lines.push("[기억해야 할 핵심 사실]");
      for (const f of facts) {
        lines.push(`- ${f.who ? `[${f.who}] ` : ""}${f.text}`);
      }
    }
    return lines.join("\n");
  }

  /** 동적 회상 기억 (history 뒤 / 현재 사용자 메시지 직전 주입 → 앞쪽 캐시를 깨지 않음) */
  function renderRecalledMemory(scenes) {
    const list = Array.isArray(scenes) ? scenes.filter(Boolean) : [];
    if (!list.length) return "";
    const lines = ["[지금 대화와 관련해 떠오른 과거 장면]"];
    for (const s of list) {
      const meta = [s.time_label, s.place].filter(Boolean).join(" · ");
      lines.push(`\n• ${s.title}${meta ? ` (${meta})` : ""}`);
      if (s.summary) lines.push(`  요약: ${s.summary}`);
      if (Array.isArray(s.events) && s.events.length) {
        for (const ev of s.events.slice(0, 6)) {
          lines.push(`  - ${ev}`);
        }
      }
    }
    return lines.join("\n").trim();
  }

  function extractJsonObject(raw) {
    const text = String(raw || "").trim();
    if (!text) throw new Error("AI 응답이 비어 있습니다.");
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced ? fenced[1].trim() : text;
    try {
      return JSON.parse(candidate);
    } catch (_) {
      const first = candidate.indexOf("{");
      const last = candidate.lastIndexOf("}");
      if (first >= 0 && last > first) {
        return JSON.parse(candidate.slice(first, last + 1));
      }
      throw new Error("AI 응답에서 JSON을 해석하지 못했습니다.");
    }
  }

  async function readSSEText(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let out = "";
    const parse = (chunk) => {
      for (const line of chunk.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let obj;
        try { obj = JSON.parse(data); } catch (_) { continue; }
        if (obj.error) throw new Error(obj.error.message || "모델 스트리밍 오류");
        const delta = obj.choices?.[0]?.delta?.content;
        if (typeof delta === "string") out += delta;
      }
    };
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() || "";
      chunks.forEach(parse);
    }
    if (buffer.trim()) parse(buffer);
    return out;
  }

  NS.core = {
    genId,
    escapeHtml,
    normalizeThread,
    normalizeFact,
    normalizeScene,
    emptyLedger,
    renderStableMemory,
    renderRecalledMemory,
    extractJsonObject,
    readSSEText
  };
})();
