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

  function normalizeUnaware(raw) {
    const arr = Array.isArray(raw)
      ? raw
      : (typeof raw === "string" ? raw.split(/[,，]+/) : []);
    return [...new Set(arr.map((v) => String(v || "").trim().slice(0, 40)).filter(Boolean))].slice(0, 12);
  }

  function normalizeThread(raw) {
    const kinds = NS.config.KIND_LIST;
    const t = raw && typeof raw === "object" ? raw : {};
    return {
      id: String(t.id || genId("th")),
      kind: kinds.includes(t.kind) ? t.kind : "pending",
      title: String(t.title || "").trim().slice(0, 140),
      detail: String(t.detail || "").trim().slice(0, 600),
      deadline: String(t.deadline || "").trim().slice(0, 80),
      aware: normalizeUnaware(t.aware),
      unaware: normalizeUnaware(t.unaware),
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

  function normalizeRelation(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    const a = String(r.a || "").trim().slice(0, 40);
    const b = String(r.b || "").trim().slice(0, 40);
    const label = String(r.label || "").trim().slice(0, 200);
    if (!a || !b || !label) return null;
    return {
      id: String(r.id || genId("rl")),
      a,
      b,
      dir: r.dir === "one" ? "one" : "two",
      label
    };
  }

  function normalizeQuote(raw) {
    if (!raw) return null;
    if (typeof raw === "string") {
      const text = raw.trim().slice(0, 260);
      return text ? { text, by: "", to: "" } : null;
    }
    if (typeof raw !== "object") return null;
    const text = String(raw.text || raw.line || "").trim().slice(0, 260);
    if (!text) return null;
    return {
      text,
      by: String(raw.by || "").trim().slice(0, 40),
      to: String(raw.to || "").trim().slice(0, 40)
    };
  }

  function normalizeRecollection(raw) {
    if (!raw || typeof raw !== "object") return null;
    const who = String(raw.who || "").trim().slice(0, 40);
    const text = String(raw.text || "").trim().slice(0, 240);
    const kept = String(raw.kept || "").trim().slice(0, 180);
    const remembers = ["full", "partial", "none"].includes(raw.remembers) ? raw.remembers : "full";
    if (!who || (!text && !kept && remembers === "full")) return null;
    return { who, remembers, text, kept };
  }

  function normalizeScene(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    const events = [];
    const quotes = [];
    const recollections = [];
    for (const e of (Array.isArray(s.events) ? s.events : [])) {
      if (e && typeof e === "object" && e._t === "q") {
        const q = normalizeQuote(e);
        if (q) quotes.push(q);
      } else if (e && typeof e === "object" && e._t === "r") {
        const r = normalizeRecollection(e);
        if (r) recollections.push(r);
      } else {
        const txt = String(typeof e === "string" ? e : (e?.text || "")).trim();
        if (txt) events.push(txt);
      }
    }
    for (const rq of (Array.isArray(s.quotes) ? s.quotes : [])) {
      const q = normalizeQuote(rq);
      if (q) quotes.push(q);
    }
    for (const rr of (Array.isArray(s.recollections) ? s.recollections : [])) {
      const r = normalizeRecollection(rr);
      if (r) recollections.push(r);
    }
    const keywords = Array.isArray(s.keywords)
      ? [...new Set(s.keywords.map((k) => String(k || "").trim()).filter(Boolean))].slice(0, 16)
      : [];
    return {
      scene_id: String(s.scene_id || s.id || genId("sc")),
      title: String(s.title || "제목 없는 장면").trim().slice(0, 120),
      summary: String(s.summary || "").trim().slice(0, 1200),
      time_label: String(s.time_label || s.time || "").trim().slice(0, 100),
      place: String(s.place || "").trim().slice(0, 100),
      events: events.slice(0, 10),
      quotes: quotes.slice(0, 8),
      recollections: recollections.slice(0, 10),
      keywords,
      start_index: s.start_index != null && Number.isFinite(Number(s.start_index)) ? Number(s.start_index) : null,
      end_index: s.end_index != null && Number.isFinite(Number(s.end_index)) ? Number(s.end_index) : null,
      source: ["auto", "manual", "import"].includes(s.source) ? s.source : "auto",
      created_at: s.created_at || new Date().toISOString(),
      updated_at: s.updated_at || new Date().toISOString()
    };
  }

  /** user_memory_scenes.events(jsonb)에 quotes·recollections를 무스키마 호환으로 함께 직렬화 */
  function packSceneEvents(scene) {
    const out = (Array.isArray(scene?.events) ? scene.events : []).map((x) => String(x || "").trim()).filter(Boolean).slice(0, 10);
    for (const q of (Array.isArray(scene?.quotes) ? scene.quotes : []).slice(0, 8)) {
      if (q && q.text) out.push({ _t: "q", text: q.text, by: q.by || "", to: q.to || "" });
    }
    for (const r of (Array.isArray(scene?.recollections) ? scene.recollections : []).slice(0, 10)) {
      if (r && r.who) out.push({ _t: "r", who: r.who, remembers: r.remembers || "full", text: r.text || "", kept: r.kept || "" });
    }
    return out;
  }

  function emptyLedger(chatId) {
    return {
      chat_id: String(chatId || ""),
      threads: [],
      facts: [],
      settings: NS.config.normalizeSettings({})
    };
  }

  const THREAD_GROUP_ORDER = ["pending", "secret", "state", "promise", "emotion"];
  const COMPACT_KIND_LABELS = {
    pending: "미해결",
    secret: "비밀",
    state: "상태",
    promise: "약속",
    emotion: "감정"
  };

  function groupFactsByPerson(facts, orderOpts = null) {
    const list = (Array.isArray(facts) ? facts : []).filter((f) => f && f.text);
    const map = new Map();
    for (const f of list) {
      const rawWho = String(f.who || "").trim();
      const key = (!rawWho || rawWho === "공통") ? "공통" : rawWho;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(f);
    }
    const charName = String(orderOpts?.charName || "").trim();
    const personaName = String(orderOpts?.personaName || "").trim();
    const priority = [];
    if (charName && charName !== "공통" && map.has(charName)) priority.push(charName);
    if (personaName && personaName !== "공통" && personaName !== charName && map.has(personaName)) priority.push(personaName);
    const others = [...map.keys()].filter((k) => k !== "공통" && !priority.includes(k));
    const keys = [...priority, ...others, ...(map.has("공통") ? ["공통"] : [])];
    return keys.map((k) => ({
      key: k,
      label: k,
      items: map.get(k)
    }));
  }

  /** 고정 기억 (history 앞 주입 → 중복 없는 단일 구조: 관계 → 캐릭터/페르소나 정보 → 진행·상태) */
  function renderStableMemory(ledger, orderOpts = null) {
    if (!ledger || ledger.settings?.enabled === false) return "";
    const relations = (Array.isArray(ledger.settings?.relations) ? ledger.settings.relations : [])
      .filter((r) => r && r.a && r.b && r.label);
    const openThreads = (Array.isArray(ledger.threads) ? ledger.threads : []).filter((t) => t && t.status !== "resolved" && (t.title || t.detail));
    const facts = (Array.isArray(ledger.facts) ? ledger.facts : []).filter((f) => f && f.text);
    if (!relations.length && !openThreads.length && !facts.length) return "";

    const lines = [];
    if (relations.length) {
      lines.push("[관계]");
      for (const r of relations) {
        const arrow = r.dir === "one" ? "→" : "↔";
        lines.push(`- ${r.a} ${arrow} ${r.b}: ${r.label}`);
      }
    }
    if (facts.length) {
      const charName = String(orderOpts?.charName || "").trim();
      const personaName = String(orderOpts?.personaName || "").trim();
      const charFacts = charName ? facts.filter((f) => String(f.who || "").trim() === charName) : [];
      const personaFacts = personaName && personaName !== charName ? facts.filter((f) => String(f.who || "").trim() === personaName) : [];
      const otherFacts = facts.filter((f) => {
        const w = String(f.who || "").trim();
        return (!charName || w !== charName) && (!personaName || w !== personaName);
      });
      if (charFacts.length || personaFacts.length) {
        if (lines.length) lines.push("");
        lines.push("[캐릭터·페르소나 정보]");
        if (charFacts.length) {
          lines.push(`${charName}:`);
          for (const f of charFacts) lines.push(`- ${f.text}`);
        }
        if (personaFacts.length) {
          lines.push(`${personaName}:`);
          for (const f of personaFacts) lines.push(`- ${f.text}`);
        }
      }
      if (otherFacts.length) {
        if (lines.length) lines.push("");
        lines.push("[기타 사실]");
        for (const f of otherFacts) {
          const w = String(f.who || "").trim();
          const showTag = w && w !== "공통" && !String(f.text || "").startsWith(w);
          lines.push(showTag ? `- [${w}] ${f.text}` : `- ${f.text}`);
        }
      }
    }
    if (openThreads.length) {
      if (lines.length) lines.push("");
      lines.push("[진행·상태]");
      const byKind = new Map();
      for (const k of THREAD_GROUP_ORDER) byKind.set(k, []);
      for (const t of openThreads) {
        const k = byKind.has(t.kind) ? t.kind : "pending";
        byKind.get(k).push(t);
      }
      for (const k of THREAD_GROUP_ORDER) {
        const list = byKind.get(k);
        if (!list.length) continue;
        lines.push(`#${COMPACT_KIND_LABELS[k]}`);
        for (const t of list) {
          const core = [t.title, t.detail].filter(Boolean).join("·");
          const tags = [];
          if (t.deadline) tags.push(`기한:${t.deadline}`);
          if (Array.isArray(t.aware) && t.aware.length) tags.push(`앎:${t.aware.join(",")}`);
          if (Array.isArray(t.unaware) && t.unaware.length) tags.push(`모름:${t.unaware.join(",")}`);
          lines.push(`- ${core}${tags.length ? ` (${tags.join("|")})` : ""}`);
        }
      }
    }
    return lines.join("\n");
  }

  function parseShortDate(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    // YYYY년 M월 D일
    let m = s.match(/(\d{2,4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (m) {
      const y = Number(m[1]) < 100 ? 2000 + Number(m[1]) : Number(m[1]);
      return new Date(y, Number(m[2]) - 1, Number(m[3]));
    }
    // YY/M/D, YYYY-MM-DD, YYYY.M.D
    m = s.match(/(\d{2,4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})/);
    if (m) {
      const y = Number(m[1]) < 100 ? 2000 + Number(m[1]) : Number(m[1]);
      return new Date(y, Number(m[2]) - 1, Number(m[3]));
    }
    return null;
  }

  function formatShortDate(d) {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "";
    const yy = String(d.getFullYear() % 100).padStart(2, "0");
    return `${yy}/${d.getMonth() + 1}/${d.getDate()}`;
  }

  function computeTrackerDate(value, baseDateRaw) {
    const base = parseShortDate(baseDateRaw);
    if (!base) return "";
    const v = String(value || "").trim();
    const dMinus = v.match(/D\s*-\s*(\d+)/i);
    if (dMinus) {
      const out = new Date(base.getFullYear(), base.getMonth(), base.getDate() + Number(dMinus[1]));
      return formatShortDate(out);
    }
    const dPlus = v.match(/D\s*\+\s*(\d+)/i);
    if (dPlus) {
      const out = new Date(base.getFullYear(), base.getMonth(), base.getDate() - Number(dPlus[1]));
      return formatShortDate(out);
    }
    const daySince = v.match(/(\d+)\s*일\s*째/);
    if (daySince) {
      const n = Math.max(1, Number(daySince[1]));
      const out = new Date(base.getFullYear(), base.getMonth(), base.getDate() - (n - 1));
      return `${formatShortDate(out)}부터`;
    }
    return "";
  }

  /** 최근 메시지(상태창 포함)에서 가장 최신 작중 날짜 추출, 없으면 최신 장면 time_label 사용 */
  function extractLatestDate(messages, scenes) {
    const msgs = Array.isArray(messages) ? messages : [];
    for (let i = msgs.length - 1; i >= Math.max(0, msgs.length - 8); i--) {
      const txt = String(msgs[i]?.text || msgs[i]?.content || "").replace(/<[^>]+>/g, " ");
      const m1 = txt.match(/(20\d{2})\s*[-/.년]\s*(\d{1,2})\s*[-/.월]\s*(\d{1,2})/);
      if (m1) return `${m1[1]}/${Number(m1[2])}/${Number(m1[3])}`;
      const m2 = txt.match(/(?<!\d)(\d{2})\s*[/]\s*(\d{1,2})\s*[/]\s*(\d{1,2})(?!\d)/);
      if (m2) return `20${m2[1]}/${Number(m2[2])}/${Number(m2[3])}`;
    }
    const list = Array.isArray(scenes) ? scenes : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const parsed = parseShortDate(list[i]?.time_label || "");
      if (parsed) return formatShortDate(parsed);
    }
    return "";
  }

  /** 트래커 만료 여부: 수동 상태(expired/active) 우선, 자동(auto)일 땐 날짜/종료일 기준 */
  function isTrackerExpired(tracker, baseDateRaw) {
    const t = tracker || {};
    if (t.state === "expired") return true;
    if (t.state === "active") return false;
    const base = parseShortDate(baseDateRaw);
    if (!base) return false;
    const baseDay = new Date(base.getFullYear(), base.getMonth(), base.getDate()).getTime();
    // 종료일(endDate)이 명시돼 있으면 종료일 기준 만료 판단
    if (t.endDate) {
      const endDt = parseShortDate(t.endDate);
      if (endDt) {
        const endDay = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate()).getTime();
        return endDay < baseDay;
      }
    }
    const v = String(t.value || "").trim();
    const label = String(t.label || "").trim();
    const dStr = String(t.date || "").trim();
    if (dStr.includes("부터") || t.kind === "since" || /\d+\s*일\s*째/.test(v)) return false;

    const isCountdown = t.kind === "dday"
      || /D\s*-\s*(?:Day|\d+)|남음|잔여|카운트다운|타임리미트/i.test(`${label} ${v}`);
    if (!isCountdown) return false;

    // 기간이면 종료일 기준, 단일 날짜면 그 날짜 기준
    const targetPart = dStr.includes("~") ? dStr.split("~").pop().trim() : dStr;
    const targetDate = parseShortDate(targetPart);
    if (!targetDate) return false;

    const targetDay = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate()).getTime();
    return targetDay < baseDay;
  }

  /** 시작일("25/6/20부터")이 있는 N일째 트래커의 실시간 일수 계산 (종료일/만료 시 고정) */
  function computeLiveTrackerValue(tracker, baseDateRaw) {
    const t = tracker || {};
    const v = String(t.value || "").trim();
    const dStr = String(t.date || "").trim();
    const isSince = dStr.includes("부터") || t.kind === "since" || /\d+\s*일\s*째/.test(v);
    if (isSince) {
      const startDate = parseShortDate(dStr);
      // 종료일이 있으면 시작~종료 총 일수 표시
      const refRaw = t.endDate || (t.state === "expired" ? "" : baseDateRaw);
      const refDate = parseShortDate(refRaw);
      if (startDate && refDate) {
        const diffDays = Math.floor((new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()) - new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())) / 86400000);
        if (diffDays >= 0) return t.endDate ? `총 ${diffDays + 1}일` : `${diffDays + 1}일째`;
      }
    }
    return v;
  }

  /** 트래커 날짜 표기 통일: D-N → 24/1/10, N일째 → 24/5/16부터, 기간/종료일 → 24/5/16~24/5/23 */
  function formatTrackerDateLabel(tracker, baseDateRaw) {
    const v = String(tracker?.value || "").trim();
    const d = String(tracker?.date || "").trim();
    const endD = String(tracker?.endDate || "").trim();
    if (d && endD) {
      const startClean = d.replace(/부터\s*$/, "").split("~")[0].trim();
      return `${startClean}~${endD}`;
    }
    if (d) {
      if (d.includes("~") || d.includes("부터")) return d;
      if (/\d+\s*일\s*째/.test(v)) return `${d}부터`;
      return d;
    }
    return computeTrackerDate(v, baseDateRaw);
  }

  /** 동적 회상 기억 (history 뒤 / 현재 사용자 메시지 직전 주입 → 앞쪽 캐시를 깨지 않음) */
  function renderRecalledMemory(scenes, extras = null) {
    const list = Array.isArray(scenes) ? scenes.filter(Boolean) : [];
    const sections = [];
    if (list.length) {
      const lines = ["[관련 과거장면]"];
      for (const s of list) {
        const meta = [s.time_label, s.place].filter(Boolean).join("·");
        lines.push(`• ${s.title}${meta ? ` (${meta})` : ""}`);
        if (s.summary) lines.push(`  ${s.summary}`);
        if (Array.isArray(s.events) && s.events.length) {
          for (const ev of s.events.slice(0, 6)) lines.push(`  - ${ev}`);
        }
        if (Array.isArray(s.quotes) && s.quotes.length) {
          for (const q of s.quotes.slice(0, 4)) {
            const who = q.by ? ` (${q.by}${q.to ? `→${q.to}` : ""})` : "";
            lines.push(`  "${q.text}"${who}`);
          }
        }
        if (Array.isArray(s.recollections) && s.recollections.length) {
          for (const r of s.recollections.slice(0, 6)) {
            if (r.remembers === "none") lines.push(`  [${r.who}:기억못함]`);
            else if (r.remembers === "partial") lines.push(`  [${r.who}:흐릿] ${r.kept || r.text}`);
            else if (r.text) lines.push(`  [${r.who}] ${r.text}`);
          }
        }
      }
      sections.push(lines.join("\n").trim());
    }
    if (extras && typeof extras === "object") {
      if (Array.isArray(extras.trackers) && extras.trackers.length) {
        const activeTrackers = extras.trackers.filter((t) => !isTrackerExpired(t, extras.baseDate || ""));
        if (activeTrackers.length) {
          sections.push(`[트래커]\n${activeTrackers.map((t) => {
            const dt = formatTrackerDateLabel(t, extras.baseDate || "");
            const liveVal = computeLiveTrackerValue(t, extras.baseDate || "");
            if (dt && dt.includes("부터")) return `- ${t.label}: ${liveVal} (${dt})`;
            return dt ? `- ${t.label}: ${dt}` : `- ${t.label}: ${liveVal}`;
          }).join("\n")}`);
        }
      }
      if (Array.isArray(extras.places) && extras.places.length) {
        sections.push(`[관련 장소]\n${extras.places.map((p) => `- ${p.name}: ${p.detail}`).join("\n")}`);
      }
      if (Array.isArray(extras.keepsakes) && extras.keepsakes.length) {
        const kGroups = groupFactsByPerson(extras.keepsakes.map((k) => ({ who: k.owner || "", text: `${k.name}: ${k.detail}` })), extras.orderOpts || null);
        sections.push(`[관련 물건]\n${kGroups.map((g) => `${g.label}\n${g.items.map((x) => `- ${x.text}`).join("\n")}`).join("\n")}`);
      }
      if (Array.isArray(extras.notebook) && extras.notebook.length) {
        const nGroups = groupFactsByPerson(extras.notebook.map((n) => ({ who: n.who || "", text: n.text })), extras.orderOpts || null);
        sections.push(`[인물 수첩]\n${nGroups.map((g) => `${g.label}\n${g.items.map((x) => `- ${x.text}`).join("\n")}`).join("\n")}`);
      }
    }
    return sections.join("\n\n").trim();
  }

  function repairCommonJson(str) {
    // 1) 스마트 따옴표가 키/값 경계가 아니라 문자열 내부에 섞인 경우는 유지, BOM 제거
    let s = String(str || "").replace(/^\uFEFF/, "").trim();
    // 2) trailing comma 제거: ,] 또는 ,}
    s = s.replace(/,\s*([}\]])/g, "$1");
    // 3) 문자열 리터럴 내부의 제어문자(생 줄바꿈/탭) 이스케이프 + 누락된 닫는 따옴표 보정
    let out = "";
    let inStr = false;
    let escaped = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (escaped) { out += ch; escaped = false; continue; }
      if (inStr) {
        if (ch === "\\") { out += ch; escaped = true; continue; }
        if (ch === "\n") { out += "\\n"; continue; }
        if (ch === "\r") { out += "\\r"; continue; }
        if (ch === "\t") { out += "\\t"; continue; }
        if (ch === '"') {
          // 뒤에 공백을 건너뛰고 : , } ] 가 오면 정상 종료, 아니면 문자열 내부의 이스케이프 누락 따옴표로 간주
          let j = i + 1;
          while (j < s.length && /\s/.test(s[j])) j++;
          const next = s[j] || "";
          if (next === ":" || next === "," || next === "}" || next === "]" || next === "") {
            inStr = false;
            out += ch;
          } else {
            out += '\\"';
          }
          continue;
        }
        out += ch;
      } else {
        if (ch === '"') inStr = true;
        out += ch;
      }
    }
    return out;
  }

  function extractObjectsInArray(raw, key) {
    const re = new RegExp(`"${key}"\\s*:\\s*\\[`);
    const m = re.exec(raw);
    if (!m) return [];
    const start = m.index + m[0].length;
    const items = [];
    let i = start;
    let depth = 0;
    let objStart = -1;
    let inStr = false;
    let escaped = false;
    for (; i < raw.length; i++) {
      const ch = raw[i];
      if (escaped) { escaped = false; continue; }
      if (inStr) {
        if (ch === "\\") escaped = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === "{") {
        if (depth === 0) objStart = i;
        depth++;
      } else if (ch === "}") {
        if (depth > 0) depth--;
        if (depth === 0 && objStart >= 0) {
          const chunk = raw.slice(objStart, i + 1);
          try {
            items.push(JSON.parse(chunk));
          } catch (_) {
            try { items.push(JSON.parse(repairCommonJson(chunk))); } catch (_) {}
          }
          objStart = -1;
        }
      } else if (ch === "]" && depth === 0) {
        break;
      }
    }
    return items;
  }

  function extractJsonObject(raw) {
    const text = String(raw || "").trim();
    if (!text) throw new Error("AI 응답이 비어 있습니다.");
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced ? fenced[1].trim() : text;
    const first = candidate.indexOf("{");
    const last = candidate.lastIndexOf("}");
    const slice = (first >= 0 && last > first) ? candidate.slice(first, last + 1) : candidate;

    // 1차: 표준 JSON 파싱
    try { return JSON.parse(slice); } catch (_) {}

    // 2차: 흔한 문법 실수(트레일링 콤마, 생 줄바꿈, 내부 따옴표) 자동 복구
    const repaired = repairCommonJson(slice);
    try { return JSON.parse(repaired); } catch (_) {}

    // 3차: 응답이 중간에 잘렸거나 일부 요소만 망가진 경우, 정상 완성된 장면/장부/사실만 살려냄 (돈 낭비 방지!)
    const salvaged = {};
    let salvagedCount = 0;
    for (const k of ["scenes", "threads", "new_threads", "facts", "new_facts", "add_facts", "update_facts", "add_threads", "update_threads", "add_scenes", "update_scenes"]) {
      const arr = extractObjectsInArray(repaired, k);
      if (arr.length) {
        salvaged[k] = arr;
        salvagedCount += arr.length;
      }
    }
    if (salvagedCount > 0) {
      salvaged.__salvaged = true;
      return salvaged;
    }

    // 최종 실패 시 원인을 구체적으로 알림
    try {
      JSON.parse(slice);
    } catch (err) {
      throw new Error(`AI 응답 JSON 해석 실패: ${err.message}`);
    }
    throw new Error("AI 응답에서 JSON을 해석하지 못했습니다.");
  }

  async function callJsonWithFallback({ connection, messages, maxTokens = 4096, temperature = 0.2, retries = 1 }) {
    const connEffort = String(connection?.reasoningEffort || "default").trim().toLowerCase();
    const params = {
      max_tokens: maxTokens,
      temperature,
      response_format: { type: "json_object" }
    };
    // 사용자가 모델 연결에 직접 지정한 추론 세기가 있을 때만 존중 (임의로 low로 낮추지 않음!)
    if (connEffort && connEffort !== "default") {
      params.reasoning = { effort: connEffort };
    }

    const doFetch = async (p) => {
      try {
        return await window.__ujooChatFetch({ connection, messages, parameters: p });
      } catch (err) {
        if (/response_format|json_object|unsupported|invalid.*parameter/i.test(String(err?.message || ""))) {
          const withoutFmt = { ...p };
          delete withoutFmt.response_format;
          return await window.__ujooChatFetch({ connection, messages, parameters: withoutFmt });
        }
        throw err;
      }
    };

    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const response = await doFetch(params);
        const text = await readSSEText(response);
        if (!String(text || "").trim()) {
          throw new Error("모델에서 빈 응답이 돌아왔어요.");
        }
        return text;
      } catch (err) {
        lastErr = err;
        const msg = String(err?.message || "");
        const isTransient = /\b(429|500|502|503|504)\b|네트워크|빈 응답|Failed to fetch/i.test(msg);
        if (attempt < retries && isTransient) {
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error("AI 요청에 실패했습니다.");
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
    THREAD_GROUP_ORDER,
    groupFactsByPerson,
    parseShortDate,
    formatShortDate,
    extractLatestDate,
    isTrackerExpired,
    computeLiveTrackerValue,
    computeTrackerDate,
    formatTrackerDateLabel,
    normalizeThread,
    normalizeFact,
    normalizeRelation,
    normalizeQuote,
    normalizeRecollection,
    normalizeScene,
    packSceneEvents,
    emptyLedger,
    renderStableMemory,
    renderRecalledMemory,
    extractJsonObject,
    readSSEText,
    callJsonWithFallback
  };
})();
