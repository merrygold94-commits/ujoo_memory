/* 우주서재 (ujoo_memory) - index.js
   우주챗 확장 진입점:
   - 같은 GitHub 저장소의 src/*.js 모듈을 순서대로 로드
   - prompt.js의 __ujooPromptMemoryHook 등록 (고정 기억 앞 / 동적 회상 뒤 → 캐싱 보존)
   - 답변 완료 시 __ujooOnTurnComplete 등록 (백그라운드 장면 접기)
   - 확장 OFF 시 모든 UI와 훅을 깔끔하게 정리 */
(function () {
  if (typeof window.__ujooMemoryCleanup === "function") {
    try { window.__ujooMemoryCleanup(); } catch (_) {}
  }

  const MODULE_FILES = [
    "src/config.js",
    "src/core.js",
    "src/db.js",
    "src/vectors.js",
    "src/recall.js",
    "src/conflicts.js",
    "src/chapters.js",
    "src/fold.js",
    "src/import-summary.js",
    "src/correct.js",
    "src/ui.js"
  ];

  const extCtx = window.__ujooExtContext || {};
  const extId = extCtx.id || null;

  function resolveBaseUrl() {
    if (extCtx.baseUrl) return extCtx.baseUrl;
    if (typeof db !== "undefined" && Array.isArray(db.extensions)) {
      const hit = db.extensions.find((e) =>
        e && e.enabled && e.repoFullName && /ujoo[_-]?memory|memory|서재/i.test(`${e.repoFullName} ${e.name || ""}`)
      );
      if (hit) {
        return `https://raw.githubusercontent.com/${hit.repoFullName}/${hit.branch || "main"}/`;
      }
    }
    return "";
  }

  let disposed = false;
  let prevPromptHook = null;
  let prevPrepareHook = null;
  let prevTurnHook = null;
  let cachedModelRecall = { key: "", list: null };

  async function prepareMemoryHook(chara, ch, currentText) {
    if (typeof prevPrepareHook === "function") {
      try { await prevPrepareHook(chara, ch, currentText); } catch (_) {}
    }
    if (disposed || !ch?.id) return;
    const NS = window.__ujooMemModules;
    const entry = NS?.db?.getCached?.(ch.id);
    if (!entry || !entry.loaded || entry.ledger?.settings?.enabled === false) return;
    const mode = entry.ledger?.settings?.recallMode || "fast";
    if (!["model", "embed", "hybrid"].includes(mode)) return;

    const msgs = Array.isArray(ch.messages) ? ch.messages : [];
    const opts = {
      ...entry.ledger.settings,
      chatId: ch.id,
      chara,
      connection: NS.config.resolveConnection(entry.ledger.settings, chara)
    };
    const key = `${ch.id}::${mode}::${String(currentText || "").slice(0, 200)}::${entry.scenes.length}`;
    let list = null;
    if (mode === "embed") {
      list = await NS.recall.vectorRecall(entry.scenes, entry.ledger, msgs, currentText, opts);
    } else if (mode === "hybrid") {
      list = await NS.recall.hybridRecall(entry.scenes, entry.ledger, msgs, currentText, opts);
    } else if (mode === "model" && opts.connection?.key) {
      list = await NS.recall.modelRecall(entry.scenes, entry.ledger, msgs, currentText, opts);
    }
    if (Array.isArray(list)) cachedModelRecall = { key, list };
  }

  function promptMemoryHook(chara, ch, currentText) {
    const out = typeof prevPromptHook === "function" ? prevPromptHook(chara, ch, currentText) : null;
    if (disposed || !ch?.id) return out;
    const NS = window.__ujooMemModules;
    const entry = NS?.db?.getCached?.(ch.id);
    if (!entry || !entry.loaded || entry.ledger?.settings?.enabled === false) {
      return out;
    }

    const activePersona = (typeof window.__ujooActivePersonaV52 === "function" && chara && ch)
      ? window.__ujooActivePersonaV52(chara, ch)
      : null;
    const stable = NS.core.renderStableMemory(entry.ledger, {
      charName: chara?.name || "",
      personaName: activePersona?.name || ""
    });
    const msgs = Array.isArray(ch.messages) ? ch.messages : [];
    const mode = entry.ledger?.settings?.recallMode || "fast";
    const rKey = `${ch.id}::${mode}::${String(currentText || "").slice(0, 200)}::${entry.scenes.length}`;
    const recalledList = (["model", "embed", "hybrid"].includes(mode) && cachedModelRecall.key === rKey && Array.isArray(cachedModelRecall.list))
      ? cachedModelRecall.list
      : NS.recall.fastRecall(entry.scenes, entry.ledger, msgs, currentText, entry.ledger.settings);
    const extras = typeof NS.recall.collectRecallExtras === "function"
      ? NS.recall.collectRecallExtras(entry.ledger.settings, msgs, currentText)
      : null;
    if (extras) {
      extras.orderOpts = { charName: chara?.name || "", personaName: activePersona?.name || "" };
      extras.baseDate = typeof NS.core.extractLatestDate === "function"
        ? NS.core.extractLatestDate(msgs, entry.scenes || [])
        : (([...(entry.scenes || [])].reverse().find((sc) => sc?.time_label)?.time_label) || "");
    }
    const recall = NS.core.renderRecalledMemory(recalledList.map((x) => x.scene), extras);

    return {
      stable: [out?.stable, stable].filter(Boolean).join("\n\n"),
      recall: [out?.recall, recall].filter(Boolean).join("\n\n")
    };
  }

  function onTurnCompleteHook(chara, ch) {
    if (typeof prevTurnHook === "function") {
      try { prevTurnHook(chara, ch); } catch (_) {}
    }
    if (disposed || !chara || !ch?.id) return;
    const NS = window.__ujooMemModules;
    if (!NS?.fold?.runFoldIfNeeded) return;
    // 응답 흐름을 막지 않도록 백그라운드 실행
    NS.fold.runFoldIfNeeded(chara, ch, { manual: false }).catch((e) => {
      console.warn("[UjooMemory] 백그라운드 정리 오류:", e);
    });
  }

  function cleanup() {
    disposed = true;
    if (window.__ujooPromptMemoryHook === promptMemoryHook) {
      window.__ujooPromptMemoryHook = prevPromptHook || undefined;
    }
    if (window.__ujooPrepareMemoryHook === prepareMemoryHook) {
      window.__ujooPrepareMemoryHook = prevPrepareHook || undefined;
    }
    if (window.__ujooOnTurnComplete === onTurnCompleteHook) {
      window.__ujooOnTurnComplete = prevTurnHook || undefined;
    }
    try { window.__ujooMemModules?.ui?.unmount?.(); } catch (_) {}
    try { window.__ujooMemModules?.vectors?.clearCache?.(); } catch (_) {}
    try { window.__ujooMemModules?.db?.clearCache?.(); } catch (_) {}
    if (window.__ujooMemoryCleanup === cleanup) {
      delete window.__ujooMemoryCleanup;
    }
  }

  window.__ujooMemoryCleanup = cleanup;
  if (extId) {
    window[`__ujooExtCleanup_${extId}`] = cleanup;
  }

  async function boot() {
    const baseUrl = resolveBaseUrl();
    if (!baseUrl) {
      console.error("[UjooMemory] 확장 저장소 Base URL을 찾지 못했습니다.");
      return;
    }
    const ver = Date.now();
    window.__ujooMemModules = {};

    const codes = await Promise.all(
      MODULE_FILES.map(async (rel) => {
        const res = await fetch(`${baseUrl}${rel}?v=${ver}`);
        if (!res.ok) throw new Error(`${rel} 로드 실패 (HTTP ${res.status})`);
        return { rel, code: await res.text() };
      })
    );

    if (disposed) return;

    for (const item of codes) {
      // raw.githubusercontent.com의 text/plain 응답도 안전하게 실행
      new Function(item.code)();
    }

    if (disposed) return;

    prevPromptHook = typeof window.__ujooPromptMemoryHook === "function" ? window.__ujooPromptMemoryHook : null;
    prevPrepareHook = typeof window.__ujooPrepareMemoryHook === "function" ? window.__ujooPrepareMemoryHook : null;
    prevTurnHook = typeof window.__ujooOnTurnComplete === "function" ? window.__ujooOnTurnComplete : null;
    window.__ujooPromptMemoryHook = promptMemoryHook;
    window.__ujooPrepareMemoryHook = prepareMemoryHook;
    window.__ujooOnTurnComplete = onTurnCompleteHook;

    window.__ujooMemModules.ui.mount();

    // 이미 채팅방이 열려 있으면 즉시 해당 방 기억을 캐시에 적재
    if (typeof activeChat !== "undefined" && activeChat) {
      window.__ujooMemModules.db.ensureLoaded(activeChat);
    }

    console.log("[UjooMemory] 우주서재 로드 완료");
  }

  boot().catch((err) => {
    console.error("[UjooMemory] 초기화 실패:", err);
  });
})();
