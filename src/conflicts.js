/* 우주서재 (ujoo_memory) - src/conflicts.js
   AI 호출 0의 규칙 기반 기억 충돌 알림 (같은 인물 사실 간 부정·숫자·관계 모순 감지) */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  const NEG_RE = /(못\s*먹|먹지\s*못|안\s*먹|불가|싫어|못함|없음|없다|모름|모른다|기피|알레르기|금지|아니|불호|비흡연|금주|미혼)/;
  const POS_RE = /(잘\s*먹|좋아|선호|가능|잘함|있음|있다|알고|즐김|호|흡연|음주|기혼|연인|결혼)/;
  const OPPOSITE_PAIRS = [
    [/못\s*먹|먹지\s*못|안\s*먹|알레르기|기피/, /잘\s*먹|좋아|선호|즐김/],
    [/비흡연|금연/, /흡연|담배/],
    [/금주|술\s*못/, /애주가|술\s*잘|음주/],
    [/미혼|싱글|독신/, /기혼|결혼|부부|유부/],
    [/모름|모른다|비밀/, /알고\s*있|들킴|폭로|눈치/],
    [/싫어|혐오|불호/, /좋아|사랑|선호|호감/]
  ];
  const NUMBER_RE = /(\d+)\s*(살|세|년|개월|달|주|일|cm|kg|층|호|명|번)/g;

  function topicWords(text) {
    const cleaned = String(text || "").toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ");
    return new Set(cleaned.split(/\s+/).filter((w) => w.length >= 2));
  }

  function extractTypedNumbers(text) {
    const map = new Map();
    let m;
    const s = String(text || "");
    NUMBER_RE.lastIndex = 0;
    while ((m = NUMBER_RE.exec(s)) !== null) {
      map.set(m[2], Number(m[1]));
    }
    return map;
  }

  function pairKey(idA, idB) {
    return [String(idA), String(idB)].sort().join("::");
  }

  function detectConflicts(facts, dismissedList = []) {
    const list = (Array.isArray(facts) ? facts : []).filter((f) => f && f.id && f.text);
    const dismissed = new Set(Array.isArray(dismissedList) ? dismissedList.map(String) : []);
    const byWho = new Map();
    for (const f of list) {
      const who = String(f.who || "").trim();
      if (!who) continue;
      if (!byWho.has(who)) byWho.set(who, []);
      byWho.get(who).push(f);
    }

    const out = [];
    for (const [who, group] of byWho.entries()) {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const a = group[i];
          const b = group[j];
          const key = pairKey(a.id, b.id);
          if (dismissed.has(key)) continue;

          const wa = topicWords(a.text);
          const wb = topicWords(b.text);
          const shared = [...wa].filter((w) => wb.has(w) && w.length >= 2 && !/^\d+$/.test(w));

          let reason = "";
          // 1) 같은 단위 숫자 불일치 (예: 24살 vs 26살)
          const na = extractTypedNumbers(a.text);
          const nb = extractTypedNumbers(b.text);
          for (const [unit, valA] of na.entries()) {
            if (nb.has(unit) && nb.get(unit) !== valA) {
              reason = `숫자 불일치 (${valA}${unit} ↔ ${nb.get(unit)}${unit})`;
              break;
            }
          }
          // 2) 반대 표현 쌍 충돌
          if (!reason) {
            for (const [re1, re2] of OPPOSITE_PAIRS) {
              if ((re1.test(a.text) && re2.test(b.text)) || (re2.test(a.text) && re1.test(b.text))) {
                reason = shared.length ? `상반된 표현 (공통: ${shared.slice(0, 2).join(", ")})` : "상반된 표현";
                break;
              }
            }
          }
          // 3) 공통 핵심어가 있을 때 긍정↔부정 반전
          if (!reason && shared.length >= 1) {
            const aNeg = NEG_RE.test(a.text) && !POS_RE.test(a.text);
            const bNeg = NEG_RE.test(b.text) && !POS_RE.test(b.text);
            const aPos = POS_RE.test(a.text) && !NEG_RE.test(a.text);
            const bPos = POS_RE.test(b.text) && !NEG_RE.test(b.text);
            if ((aNeg && bPos) || (aPos && bNeg)) {
              reason = `긍정/부정 충돌 (${shared.slice(0, 2).join(", ")})`;
            }
          }
          if (reason) {
            out.push({ key, who, a, b, reason });
          }
        }
      }
    }
    return out.slice(0, 20);
  }

  NS.conflicts = { detectConflicts, pairKey };
})();
