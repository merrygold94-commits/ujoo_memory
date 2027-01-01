/* 우주서재 (ujoo_memory) - src/conflicts.js
   AI 호출 0의 규칙 기반 기억 충돌 알림 (같은 인물 사실 간 부정·숫자·관계 모순 감지) */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  const NEG_RE = /(못\s*먹|먹지\s*못|안\s*먹|불가|싫어|못함|없음|없다|모름|모른다|기피|알레르기|금지|아니|불호|비흡연|금주|미혼)/;
  const POS_RE = /(잘\s*먹|좋아|선호|가능|잘함|있음|있다|알고|즐김|호|흡연|음주|기혼|연인|결혼)/;
  const OPPOSITE_PAIRS = [
    [/못\s*먹|먹지\s*못|안\s*먹|알레르기/, /잘\s*먹|좋아|선호|즐김/],
    [/기피|혐오|불호|싫어/, /좋아|사랑|선호|호감|즐김/],
    [/비흡연|금연/, /흡연|애연/],
    [/금주|술\s*못/, /애주가|술\s*잘/],
    [/미혼|싱글|독신/, /기혼|결혼|부부|유부/]
  ];
  // 단위만으로 충돌 판단해도 안전한 고유 신체/나이 속성만 엄격 비교 (년/일/개월 등 문맥에 따라 다른 단위 오탐 방지)
  const STRICT_NUMBER_RE = /(\d+)\s*(살|세|cm|kg)/g;
  const GENERIC_WORDS = new Set([
    "선호", "기피", "좋아", "싫어", "혐오", "불호", "유지", "상태", "성향", "경험", "보유",
    "관계", "습관", "과거", "현재", "정도", "수준", "가능", "불가", "있음", "없음", "중임",
    "모름", "비밀", "감정", "약속", "매우", "아주", "조금", "지속", "주의", "관련"
  ]);

  function splitClauses(text) {
    return String(text || "")
      .split(/[·,;/\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
  }

  function topicWords(text) {
    const cleaned = String(text || "").toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ");
    return new Set(
      cleaned.split(/\s+/).filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !GENERIC_WORDS.has(w))
    );
  }

  function extractTypedNumbers(text) {
    const map = new Map();
    let m;
    const s = String(text || "");
    STRICT_NUMBER_RE.lastIndex = 0;
    while ((m = STRICT_NUMBER_RE.exec(s)) !== null) {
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

          let reason = "";
          // 1) 고유 속성(나이·키·몸무게) 숫자 불일치만 정확히 감지 (예: 24살 ↔ 27살)
          const na = extractTypedNumbers(a.text);
          const nb = extractTypedNumbers(b.text);
          for (const [unit, valA] of na.entries()) {
            if (nb.has(unit) && nb.get(unit) !== valA) {
              reason = `숫자 불일치 (${valA}${unit} ↔ ${nb.get(unit)}${unit})`;
              break;
            }
          }
          // 2) 절(·, ,) 단위로 나눠 **같은 대상 단어**를 공유할 때만 반대 표현 충돌 인정
          if (!reason) {
            const caList = splitClauses(a.text);
            const cbList = splitClauses(b.text);
            outer:
            for (const ca of caList) {
              const wa = topicWords(ca);
              for (const cb of cbList) {
                const wb = topicWords(cb);
                const sharedTarget = [...wa].filter((w) => wb.has(w));
                if (!sharedTarget.length) {
                  // 비흡연↔흡연, 미혼↔기혼 등 대상이 필요 없는 완전 반대 쌍만 예외 허용
                  for (const [re1, re2] of OPPOSITE_PAIRS.slice(2)) {
                    if ((re1.test(ca) && re2.test(cb)) || (re2.test(ca) && re1.test(cb))) {
                      reason = "상반된 표현";
                      break outer;
                    }
                  }
                  continue;
                }
                for (const [re1, re2] of OPPOSITE_PAIRS) {
                  if ((re1.test(ca) && re2.test(cb)) || (re2.test(ca) && re1.test(cb))) {
                    reason = `상반된 표현 (${sharedTarget.slice(0, 2).join(", ")})`;
                    break outer;
                  }
                }
              }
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
