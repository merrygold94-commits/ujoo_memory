/* 우주서재 (ujoo_memory) - src/ui.js
   유니챗 스타일의 깔끔한 다크 기억 시트 + 기억 서재의 수동 편집·회상 필터·캐시 미리보기
   - 채팅방 상단 우측 카톡창 아이콘 왼쪽에 동일한 스타일의 책 아이콘 배치
   - 상단 인물 아바타 칩(전체 / 페르소나 / 캐릭터 / 등장인물)으로 전체 섹션 필터링
   - 진행 중인 일(원형 체크 완료) / 인물 정보 / 지난 이야기(방금 떠올린 기억 필터) / 기억 관리
   - 하단 고정 "틀렸거나 빠진 게 있으면 알려 주세요" 빠른 수정 바 */
(function () {
  const NS = (window.__ujooMemModules = window.__ujooMemModules || {});

  const STYLE_ID = "ujoo-mem-style";
  const BTN_ID = "ujoo-mem-btn";
  const OVERLAY_ID = "ujoo-mem-overlay";

  let mainView = "memory";       // memory | notes | preview | settings
  let notePopupKind = "";        // "" | "chapters" | "trackers" | "places" | "keepsakes" | "notebook"
  let notePopupEditId = "";      // "" for add, item id for edit
  let focusPerson = "__all__";   // "__all__" | name
  let onlyRecalled = false;
  let expandThreads = false;
  const collapsedThreadKinds = new Set();
  let expandFacts = false;
  let expandScenes = false;
  let showResolved = false;
  let showCacheTip = false;
  let manageSection = "menu";    // menu | import | people
  let editingItem = null;        // { type: 'thread'|'fact'|'scene', id } (id === "__new__" for inline add)
  let pendingImport = null;
  let importBusy = false;
  let foldBusy = false;
  let embedBusy = false;
  let correctBusy = false;
  let statusMessage = "";
  let sceneFilter = "";
  let previewQuery = "";
  let recentFoldTurnsInput = "40";
  let lastRenderKey = "";
  let rafId = null;
  let lastChatId = null;
  let lastMenuBtn = null;

  function getActiveCtx() {
    const c = (typeof db !== "undefined" && Array.isArray(db.characters) && typeof selectedChar !== "undefined" && selectedChar)
      ? db.characters.find((x) => x.id === selectedChar) || null
      : null;
    const ch = c && Array.isArray(c.chats) && typeof activeChat !== "undefined" && activeChat
      ? c.chats.find((x) => x.id === activeChat) || null
      : null;
    const persona = (typeof window.__ujooActivePersonaV52 === "function" && c && ch)
      ? window.__ujooActivePersonaV52(c, ch)
      : (typeof db !== "undefined" && Array.isArray(db.personas) && c?.personaId
        ? db.personas.find((p) => p.id === c.personaId) || db.personas[0] || null
        : null);
    return { c, ch, persona };
  }

  function isChatViewOpen() {
    const hasOpenModal = Array.from(document.querySelectorAll(".modalfoot")).some(
      (el) => el.offsetParent !== null
    );
    return Boolean(document.getElementById("composer")) && document.body.classList.contains("chat-mode") && !hasOpenModal;
  }

  function showNotice(msg, isError = false) {
    statusMessage = msg || "";
    if (isError && typeof window.ujooAlert === "function") {
      window.ujooAlert(msg, { title: "우주서재", danger: true });
    } else if (typeof toast === "function" && msg) {
      toast(msg);
    }
  }

  function confirmAction(msg, onYes, danger = false) {
    if (typeof window.ujooConfirm === "function") {
      window.ujooConfirm(msg, onYes, { title: "우주서재", yes: danger ? "삭제" : "확인", danger });
    }
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = `
      /* 상단 헤더 아이콘 버튼 (카톡창 왼쪽, ≡와 동일 규격) */
      #${BTN_ID} {
        position: fixed !important;
        margin: 0 !important;
        padding: 0 !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        z-index: 100 !important;
        cursor: pointer !important;
        box-sizing: border-box !important;
        transition: none !important;
      }

      /* 모달 오버레이 */
      #${OVERLAY_ID} {
        position: fixed;
        inset: 0;
        z-index: 2147483640;
        background: rgba(6, 6, 10, 0.72);
        backdrop-filter: blur(6px);
        display: none;
        align-items: flex-end;
        justify-content: center;
        box-sizing: border-box;
      }
      #${OVERLAY_ID}.show { display: flex; }
      @media (min-width: 640px) {
        #${OVERLAY_ID} { align-items: center; padding: 18px; }
        #ujoo-mem-sheet { border-radius: 22px !important; max-height: 88vh !important; }
      }

      #ujoo-mem-sheet {
        width: 100%;
        max-width: 540px;
        height: 90vh;
        max-height: 90vh;
        background: #141418;
        color: #f0eff4;
        border: 1px solid #2b2b34;
        border-bottom: none;
        border-radius: 22px 22px 0 0;
        box-shadow: 0 -10px 44px rgba(0, 0, 0, 0.65);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", sans-serif;
        word-break: keep-all;
      }

      /* 상단 탭바 (3열 그리드: 왼쪽 토글 / 가운데 4탭 / 오른쪽 닫기 — 완벽 수직 중앙 정렬) */
      :where(#ujoo-mem-sheet) button {
        font-family: inherit;
        box-sizing: border-box;
        -webkit-appearance: none;
        appearance: none;
        margin: 0;
      }
      .um-topbar {
        display: grid;
        grid-template-columns: 44px minmax(0, 1fr) 44px;
        align-items: center;
        height: 50px;
        padding: 0 12px;
        border-bottom: 1px solid #24242c;
        flex-shrink: 0;
        box-sizing: border-box;
      }
      .um-top-tabs {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 18px;
        height: 100%;
      }
      .um-top-tab {
        position: relative;
        height: 100%;
        border: none !important;
        background: transparent !important;
        box-shadow: none !important;
        color: #8b8b98;
        font-size: 13.8px;
        font-weight: 600;
        padding: 0 3px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        white-space: nowrap;
        cursor: pointer;
      }
      .um-top-tab.active {
        color: #ffffff;
      }
      .um-top-tab.active::after {
        content: "";
        position: absolute;
        left: -4px;
        right: -4px;
        bottom: 0;
        height: 2px;
        border-radius: 2px;
        background: #ffffff;
      }
      .um-master-toggle {
        justify-self: start;
        display: inline-flex !important;
        align-items: center;
        justify-content: flex-start;
        height: 32px;
        width: 40px;
        padding: 0 !important;
        border: none !important;
        background: transparent !important;
        box-shadow: none !important;
        outline: none;
        cursor: pointer;
        user-select: none;
      }
      .um-switch {
        position: relative;
        display: block;
        width: 36px;
        height: 20px;
        border-radius: 999px;
        background: #33333f;
        border: 1px solid #484857;
        transition: background 0.16s ease, border-color 0.16s ease;
        flex-shrink: 0;
        box-sizing: border-box;
      }
      .um-switch::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: #c8c8d4;
        transition: transform 0.16s ease, background 0.16s ease;
      }
      .um-master-toggle.on .um-switch {
        background: #754fd1;
        border-color: #9e7df0;
      }
      .um-master-toggle.on .um-switch::after {
        transform: translateX(16px);
        background: #ffffff;
      }
      .um-disabled-banner {
        padding: 9px 14px;
        background: #231d2c;
        border-bottom: 1px solid #3c3150;
        color: #cfc5e6;
        font-size: 12px;
        text-align: center;
        flex-shrink: 0;
      }
      .um-body-disabled {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        opacity: 0.36;
        pointer-events: none;
        filter: grayscale(0.45);
        user-select: none;
      }
      .um-close-x {
        justify-self: end;
        width: 32px;
        height: 32px;
        padding: 0 !important;
        border-radius: 50%;
        border: 1px solid #2e2e38 !important;
        background: #1f1f27 !important;
        color: #d6d6e0 !important;
        font-size: 15px;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }
      /* 수첩 독립 스크롤 목록 & 추가 팝업 */
      .um-note-scroll {
        max-height: 190px;
        overflow-y: auto;
        overscroll-behavior: contain;
        border-radius: 16px;
      }
      .um-note-popup-bg {
        position: absolute;
        inset: 0;
        z-index: 30;
        background: rgba(8, 8, 13, 0.72);
        backdrop-filter: blur(4px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        box-sizing: border-box;
      }
      .um-note-popup {
        width: 100%;
        max-width: 380px;
        background: #1b1a23;
        border: 1px solid #353344;
        border-radius: 18px;
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        box-shadow: 0 18px 44px rgba(0, 0, 0, 0.6);
      }
      .um-note-popup h4 {
        margin: 0 0 2px;
        font-size: 15px;
        font-weight: 700;
        color: #f4f3f9;
      }
      @media (max-width: 380px) {
        .um-top-tabs { gap: 12px; }
        .um-top-tab { font-size: 13px; }
      }

      /* 인물 아바타 칩 행 */
      .um-people-bar {
        display: flex;
        align-items: flex-start;
        gap: 12px;
        padding: 14px 16px 10px;
        overflow-x: auto;
        scrollbar-width: none;
        flex-shrink: 0;
      }
      .um-people-bar::-webkit-scrollbar { display: none; }
      .um-person {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        background: transparent;
        border: none;
        padding: 0;
        cursor: pointer;
        flex-shrink: 0;
        width: 52px;
      }
      .um-avatar {
        width: 46px;
        height: 46px;
        border-radius: 50%;
        background: #26262e;
        color: #ecebf2;
        border: 2px solid transparent;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 16px;
        font-weight: 600;
        overflow: hidden;
        box-sizing: border-box;
        transition: border-color 0.15s ease;
      }
      .um-avatar img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .um-person.active .um-avatar {
        border-color: #ffffff;
      }
      .um-person-name {
        font-size: 11px;
        color: #9696a4;
        max-width: 54px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .um-person.active .um-person-name {
        color: #ffffff;
        font-weight: 600;
      }
      .um-help-btn {
        width: 22px;
        height: 22px;
        border-radius: 50%;
        border: 1px solid #3c3c48;
        background: transparent;
        color: #8c8c9a;
        font-size: 12px;
        margin-top: 12px;
        cursor: pointer;
        flex-shrink: 0;
      }

      /* 본문 스크롤 (다크 테마 스크롤바 적용) */
      .um-scroll,
      .um-note-scroll,
      .um-preview {
        scrollbar-width: thin;
        scrollbar-color: #3c3a4c transparent;
      }
      .um-scroll::-webkit-scrollbar,
      .um-note-scroll::-webkit-scrollbar,
      .um-preview::-webkit-scrollbar {
        width: 5px;
        height: 5px;
      }
      .um-scroll::-webkit-scrollbar-track,
      .um-note-scroll::-webkit-scrollbar-track,
      .um-preview::-webkit-scrollbar-track {
        background: transparent;
      }
      .um-scroll::-webkit-scrollbar-thumb,
      .um-note-scroll::-webkit-scrollbar-thumb,
      .um-preview::-webkit-scrollbar-thumb {
        background: #3c3a4c;
        border-radius: 999px;
      }
      .um-scroll::-webkit-scrollbar-thumb:hover,
      .um-note-scroll::-webkit-scrollbar-thumb:hover,
      .um-preview::-webkit-scrollbar-thumb:hover {
        background: #57526d;
      }
      .um-scroll {
        flex: 1;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 10px 14px 20px;
        display: flex;
        flex-direction: column;
        gap: 18px;
      }
      .um-scroll.is-tab-top {
        padding-top: 18px;
      }
      .um-person-chip-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 11px 14px;
        border-bottom: 1px solid #2a2a33;
        gap: 8px;
      }
      .um-person-chip-row:last-child { border-bottom: none; }
      .um-person-chip-info {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .um-person-mini-av {
        width: 30px;
        height: 30px;
        border-radius: 50%;
        background: #2b263e;
        color: #f0ecfa;
        font-size: 13px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        flex-shrink: 0;
      }
      .um-person-mini-av img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .um-person-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        padding: 2px 2px 0;
      }
      .um-person-head-title {
        font-size: 20px;
        font-weight: 700;
        color: #fff;
        display: flex;
        align-items: baseline;
        gap: 8px;
      }
      .um-person-role {
        font-size: 12px;
        color: #8d8d9b;
        font-weight: 500;
      }

      /* 섹션 헤더 */
      .um-sec {
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .um-sec-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 28px;
        padding: 0 2px;
        flex-wrap: nowrap;
      }
      .um-sec-title {
        font-size: 14.5px;
        font-weight: 700;
        color: #f4f4f8;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .um-sec-actions {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
        flex-wrap: nowrap;
      }
      .um-sec-count {
        font-size: 12px;
        font-weight: 600;
        color: #8d8d9b;
        white-space: nowrap;
      }
      .um-sec-hint {
        font-size: 11.2px;
        color: #8a8a98;
        white-space: nowrap;
      }
      .um-pill-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 26px;
        border: 1px solid #353540 !important;
        background: #23232b !important;
        color: #d7d7e2 !important;
        border-radius: 999px;
        padding: 0 10px !important;
        font-size: 11.2px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .um-pill-btn.active {
        background: #3b2c59 !important;
        border-color: #8f6ad4 !important;
        color: #f1eaff !important;
      }

      /* 그룹 카드 (유니챗 스타일) */
      .um-thread-groups {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .um-subsec-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 14px;
        background: #1a1a21;
        border-bottom: 1px solid #2a2a33;
      }
      .um-subsec-head.is-toggle {
        cursor: pointer;
        user-select: none;
      }
      .um-subsec-head.is-toggle:active {
        background: #23232e;
      }
      .um-group.is-collapsed .um-subsec-head {
        border-bottom: none;
      }
      .um-subsec-title {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.2px;
        font-weight: 700;
        color: #e4e3ee;
      }
      .um-subsec-count {
        font-size: 11px;
        font-weight: 600;
        color: #8f8f9e;
      }
      .um-group {
        background: #1f1f25;
        border: 1px solid #2b2b34;
        border-radius: 16px;
        overflow: hidden;
      }
      .um-thread-row {
        display: flex;
        align-items: flex-start;
        gap: 11px;
        padding: 13px 14px;
        border-bottom: 1px solid #2a2a33;
      }
      .um-thread-row:last-child { border-bottom: none; }
      .um-thread-row.is-resolved { opacity: 0.52; }
      .um-check-btn {
        width: 20px;
        height: 20px;
        margin-top: 2px;
        border-radius: 50%;
        border: 1.8px solid #6b6b7a;
        background: transparent;
        color: #fff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        cursor: pointer;
        padding: 0;
      }
      .um-check-btn.done {
        background: #7d5cd1;
        border-color: #9e81ea;
      }
      .um-check-btn.secret {
        border: none;
        color: #a8a8b8;
      }
      .um-thread-body {
        flex: 1;
        min-width: 0;
        cursor: pointer;
      }
      .um-thread-text {
        font-size: 13.5px;
        line-height: 1.48;
        color: #ecebf2;
      }
      .um-thread-meta {
        margin-top: 4px;
        font-size: 11.5px;
        color: #8c8c9c;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px 8px;
      }
      .um-meta-chip {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        font-size: 10.8px;
        padding: 1px 6px;
        border-radius: 6px;
        background: #272731;
        color: #b7b7c6;
      }
      .um-meta-chip.secret {
        background: #33291d;
        color: #f0cf8b;
      }
      .um-meta-chip.aware {
        background: #1d3328;
        color: #8ee0b5;
      }
      .um-expand-row {
        width: 100%;
        border: none;
        border-top: 1px solid #2a2a33;
        background: transparent;
        color: #d6d6e0;
        font-size: 12.5px;
        font-weight: 600;
        padding: 12px 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        cursor: pointer;
      }

      /* 인물 정보 카드 */
      .um-fact-item {
        padding: 11px 14px;
        border-bottom: 1px solid #2a2a33;
        cursor: pointer;
      }
      .um-fact-item:last-child { border-bottom: none; }
      .um-fact-text {
        font-size: 13.3px;
        line-height: 1.52;
        color: #ecebf2;
      }
      .um-fact-tag {
        display: inline-block;
        margin-right: 6px;
        padding: 1px 6px;
        border-radius: 6px;
        font-size: 10.8px;
        font-weight: 700;
        background: #272734;
        color: #b5b5c8;
        vertical-align: 1px;
      }
      .um-fact-tag.is-main {
        background: #33294d;
        color: #d6c3ff;
      }
      .um-fact-who {
        margin-top: 4px;
        font-size: 11.5px;
        color: #8c8c9c;
      }

      /* 지난 이야기 카드 */
      .um-scene-card {
        background: #1f1f25;
        border: 1px solid #2b2b34;
        border-radius: 16px;
        padding: 13px 14px;
        display: flex;
        flex-direction: column;
        gap: 7px;
        cursor: pointer;
      }
      .um-scene-range {
        font-size: 11.5px;
        color: #8a8a98;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .um-scene-title {
        font-size: 13.8px;
        font-weight: 700;
        color: #f6f6fb;
        line-height: 1.4;
      }
      .um-scene-time {
        color: #9696a6;
        font-weight: 500;
        margin-right: 5px;
      }
      .um-scene-text {
        font-size: 13px;
        line-height: 1.55;
        color: #d4d4df;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .um-scene-events {
        margin: 0;
        padding-left: 16px;
        font-size: 12.2px;
        line-height: 1.5;
        color: #b2b2c2;
      }
      .um-recalled-badge {
        font-size: 10.5px;
        font-weight: 700;
        color: #d7c4ff;
        background: #352853;
        padding: 2px 7px;
        border-radius: 999px;
      }

      /* 기억 관리 메뉴 행 */
      .um-manage-link {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        background: transparent;
        border: none;
        border-top: 1px solid #24242c;
        color: #dcdce6;
        font-size: 14px;
        font-weight: 600;
        padding: 14px 4px 6px;
        cursor: pointer;
      }

      /* 하단 빠른 수정 바 */
      .um-fix-bar {
        padding: 10px 14px calc(12px + env(safe-area-inset-bottom, 0px));
        border-top: 1px solid #24242c;
        background: #141418;
        flex-shrink: 0;
      }
      .um-fix-label {
        font-size: 11.5px;
        color: #8f8f9e;
        margin: 0 0 7px 4px;
      }
      .um-fix-capsule {
        display: flex;
        align-items: center;
        gap: 8px;
        background: #202028;
        border: 1px solid #30303b;
        border-radius: 999px;
        padding: 5px 6px 5px 14px;
      }
      .um-fix-input {
        flex: 1;
        min-width: 0;
        border: none;
        background: transparent;
        color: #f3f3f8;
        font: inherit;
        font-size: 13px;
        outline: none;
      }
      .um-fix-input::placeholder { color: #787886; }
      .um-fix-send {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: #3d3d4a;
        color: #f2f2f7;
        font-size: 15px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
      }
      .um-fix-send.ready {
        background: #7c56cf;
        color: #fff;
      }
      .um-fix-send:disabled {
        opacity: 0.5;
        cursor: wait;
      }

      /* 편집 / 관리 공통 */
      .um-editor {
        background: #1e1e26;
        border: 1px solid #353545;
        border-radius: 14px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .um-field { display: flex; flex-direction: column; gap: 4px; }
      .um-field label { font-size: 11.8px; color: #b5b5c5; font-weight: 600; }
      .um-field input,
      .um-field textarea,
      .um-field select {
        width: 100%;
        box-sizing: border-box;
        background: #131319;
        color: #f0eff6;
        border: 1px solid #323240;
        border-radius: 10px;
        padding: 9px 11px;
        font: inherit;
        font-size: 13px;
      }
      .um-field textarea { min-height: 82px; resize: vertical; line-height: 1.5; }
      .um-field select { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; height: 38px; }
      .um-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .um-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
      .um-btn {
        border: 1px solid #383846;
        background: #25252f;
        color: #e6e6f0;
        border-radius: 10px;
        padding: 7px 12px;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .um-btn.primary { background: #6e46c7; border-color: #8f69e0; color: #fff; }
      .um-btn.danger { background: #3b1e28; border-color: #8f3c55; color: #ffc1cf; }
      .um-btn:disabled { opacity: 0.55; cursor: wait; }
      .um-empty {
        text-align: center;
        padding: 20px 12px;
        color: #8e8e9d;
        font-size: 12.8px;
        line-height: 1.55;
        background: #1a1a21;
        border: 1px dashed #2e2e39;
        border-radius: 14px;
      }
      .um-alert {
        padding: 11px 12px;
        border-radius: 12px;
        background: #3a1f28;
        border: 1px solid #863c51;
        color: #ffd0da;
        font-size: 12.5px;
        line-height: 1.5;
      }
      .um-info {
        padding: 10px 12px;
        border-radius: 12px;
        background: #221d33;
        border: 1px solid #483b70;
        color: #dfd4ff;
        font-size: 12.2px;
        line-height: 1.5;
      }
      .um-menu-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        text-align: left;
        background: #1f1f25;
        border: 1px solid #2b2b34;
        border-radius: 14px;
        padding: 14px;
        color: #f0eff6;
        cursor: pointer;
        gap: 10px;
      }
      .um-menu-card b { display: block; font-size: 13.8px; margin-bottom: 3px; }
      .um-menu-card span { font-size: 11.8px; color: #9696a5; }
      .um-preview {
        background: #12101a;
        border: 1px solid #2e2942;
        border-radius: 12px;
        padding: 13px 14px;
        font-size: 12.6px;
        line-height: 1.65;
        color: #ddd8ef;
        white-space: pre-wrap;
        word-break: break-word;
        min-height: 90px;
        max-height: 280px;
        overflow-y: auto;
        overscroll-behavior: contain;
      }
      .um-stat-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
      }
      .um-stat {
        background: #1f1c2b;
        border: 1px solid #302b44;
        border-radius: 12px;
        padding: 10px;
        text-align: center;
      }
      .um-stat b {
        display: block;
        font-size: 15px;
        color: #f3efff;
      }
      .um-stat span {
        display: block;
        margin-top: 2px;
        font-size: 11px;
        color: #9e96b8;
      }
      .um-kind-badge {
        display: inline-block;
        font-size: 10.5px;
        font-weight: 700;
        padding: 1.5px 6px;
        border-radius: 6px;
        margin-right: 6px;
        vertical-align: 1px;
        background: #2e2647;
        color: #cbb2ff;
      }
      .um-kind-badge.promise { background: #26314c; color: #9fc5ff; }
      .um-kind-badge.emotion { background: #3f2439; color: #f6b3e1; }
      .um-kind-badge.secret { background: #382c1f; color: #f4d089; }
      .um-kind-badge.state { background: #1f3632; color: #96e6d4; }
      .um-kw-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 2px;
      }
      .um-kw {
        font-size: 10.5px;
        padding: 1px 7px;
        border-radius: 999px;
        background: #292638;
        color: #b4accb;
      }
      .um-why-card {
        background: #1d1a28;
        border: 1px solid #322c49;
        border-radius: 12px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .um-why-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12.8px;
        font-weight: 700;
        color: #efeaff;
      }
      .um-score {
        font-size: 11px;
        color: #cbb2ff;
        background: #332752;
        padding: 2px 8px;
        border-radius: 999px;
        white-space: nowrap;
      }
      .um-search-input {
        width: 100%;
        box-sizing: border-box;
        background: #181622;
        color: #f0eff6;
        border: 1px solid #302c42;
        border-radius: 10px;
        padding: 8px 11px;
        font: inherit;
        font-size: 12.5px;
        outline: none;
      }
      .um-muted { font-size: 11.8px; color: #9696a5; line-height: 1.5; }
      @media (max-width: 480px) { .um-grid2 { grid-template-columns: 1fr; } }
    `;
    document.head.appendChild(st);
  }

  // ---------------------------------------------------------
  // 상단 헤더 버튼 위치 추적 (카톡창 아이콘 바로 왼쪽)
  // ---------------------------------------------------------
  function registerHeaderSlot() {
    const order = (window.__ujooHeaderOrder = Array.isArray(window.__ujooHeaderOrder) ? window.__ujooHeaderOrder : []);
    if (!order.includes(BTN_ID)) order.push(BTN_ID);
  }

  function unregisterHeaderSlot() {
    if (!Array.isArray(window.__ujooHeaderOrder)) return;
    window.__ujooHeaderOrder = window.__ujooHeaderOrder.filter((id) => id !== BTN_ID);
  }

  function findMenuBtn() {
    const found = Array.from(document.querySelectorAll(".chathead button, .chat-topless button, button")).find((b) => {
      if ([BTN_ID, "ujoo-comm-btn", "ujoo-talk-btn", "ujoo-ghost-toggle-btn", "ujoo-ghost-cfg-btn"].includes(b.id)) return false;
      const t = (b.textContent || "").trim();
      const label = b.getAttribute("aria-label") || "";
      const r = b.getBoundingClientRect();
      return (t === "≡" || label.includes("메뉴")) && r.width > 0 && r.height > 0 && r.right >= window.innerWidth * 0.6;
    });
    if (found) { lastMenuBtn = found; return found; }
    if (lastMenuBtn && document.contains(lastMenuBtn)) {
      const r = lastMenuBtn.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return lastMenuBtn;
    }
    return null;
  }

  function applyHeaderBtnStyle(btn, menuBtn) {
    const mr = menuBtn.getBoundingClientRect();
    const cs = window.getComputedStyle(menuBtn);
    const gap = 8;

    // 고정 기본 버튼(유령, 유령설정, 카톡) 중 가장 왼쪽 좌표 기준
    const fixedIds = ["ujoo-ghost-toggle-btn", "ujoo-ghost-cfg-btn", "ujoo-talk-btn"];
    let baseLeft = mr.left;
    for (const id of fixedIds) {
      const el = document.getElementById(id);
      if (!el || el.style.display === "none") continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.left < baseLeft) baseLeft = r.left;
    }

    // window.__ujooHeaderOrder에 등록된 확장 버튼들을 토글 ON 순서대로 왼쪽으로 쌓음
    const rawOrder = Array.isArray(window.__ujooHeaderOrder) ? window.__ujooHeaderOrder : [];
    const order = [];
    for (const id of [...rawOrder, BTN_ID, "ujoo-comm-btn"]) {
      const el = document.getElementById(id);
      if (el && el.style.display !== "none" && !order.includes(id)) order.push(id);
    }
    const slot = Math.max(0, order.indexOf(BTN_ID));
    const leftPx = Math.max(8, baseLeft - (mr.width + gap) * (slot + 1));

    btn.style.setProperty("width", `${mr.width}px`, "important");
    btn.style.setProperty("height", `${mr.height}px`, "important");
    btn.style.setProperty("top", `${mr.top}px`, "important");
    btn.style.setProperty("left", `${leftPx}px`, "important");
    btn.style.setProperty("right", "auto", "important");
    btn.style.setProperty("background", cs.backgroundColor, "important");
    btn.style.setProperty("border", `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`, "important");
    btn.style.setProperty("border-radius", cs.borderTopLeftRadius, "important");
    btn.style.setProperty("color", cs.color, "important");
    btn.style.setProperty("box-shadow", cs.boxShadow, "important");
  }

  function ensureHeaderButton() {
    if (!isChatViewOpen()) {
      document.getElementById(BTN_ID)?.remove();
      return;
    }
    registerHeaderSlot();
    let btn = document.getElementById(BTN_ID);
    if (!btn) {
      btn = document.createElement("button");
      btn.id = BTN_ID;
      btn.type = "button";
      btn.title = "우주서재 (장기기억)";
      btn.setAttribute("aria-label", "우주서재 열기");
      btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`;
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openModal();
      });
      document.body.appendChild(btn);
    } else if (btn.parentElement !== document.body) {
      document.body.appendChild(btn);
    }

    const menuBtn = findMenuBtn();
    if (menuBtn) {
      applyHeaderBtnStyle(btn, menuBtn);
    } else {
      btn.style.setProperty("width", "38px", "important");
      btn.style.setProperty("height", "38px", "important");
      btn.style.setProperty("top", "10px", "important");
      btn.style.setProperty("left", "auto", "important");
      btn.style.setProperty("right", "106px", "important");
    }
  }

  // ---------------------------------------------------------
  // 인물 목록 추출 (중복·난립 방지: 전체 / 페르소나 / 캐릭터 3개 고정)
  // ---------------------------------------------------------
  function buildPeopleList(c, persona) {
    const out = [];
    const seen = new Set();
    const add = (name, role, img) => {
      const n = String(name || "").trim();
      if (!n || seen.has(n)) return;
      seen.add(n);
      out.push({ name: n, role, img: img || "" });
    };
    if (persona?.name) add(persona.name, "페르소나", persona.image || persona.avatar || "");
    if (c?.name) add(c.name, "캐릭터", c.image || "");
    return out;
  }

  function renderRelationEditor(r, defaultA = "") {
    const e = NS.core.escapeHtml;
    const cur = r || { a: defaultA || "", b: "", dir: "two", label: "" };
    return `
      <div class="um-editor">
        <div class="um-grid2">
          <div class="um-field">
            <label>인물 A</label>
            <input id="umEdRelA" value="${e(cur.a || "")}" placeholder="예: 이도하">
          </div>
          <div class="um-field">
            <label>인물 B</label>
            <input id="umEdRelB" value="${e(cur.b || "")}" placeholder="예: 차유건">
          </div>
        </div>
        <div class="um-field">
          <label>방향</label>
          <select id="umEdRelDir">
            <option value="two" ${cur.dir !== "one" ? "selected" : ""}>쌍방 (A ↔ B)</option>
            <option value="one" ${cur.dir === "one" ? "selected" : ""}>일방 (A → B)</option>
          </select>
        </div>
        <div class="um-field">
          <label>관계 설명 (호칭·태도·거리감)</label>
          <input id="umEdRelLabel" value="${e(cur.label || "")}" placeholder="예: 비밀 연애·동거 / 경계 중">
        </div>
        <div class="um-row">
          <div>${r?.id ? `<button type="button" class="um-btn danger" data-act="del-relation" data-id="${e(r.id)}">삭제</button>` : ""}</div>
          <div style="display:flex;gap:6px">
            <button type="button" class="um-btn" data-act="cancel-edit">취소</button>
            <button type="button" class="um-btn primary" data-act="save-relation" data-id="${e(r?.id || "")}">저장</button>
          </div>
        </div>
      </div>`;
  }

  function filterByPerson(entry, person) {
    const threads = (entry.ledger.threads || []).filter((t) => (showResolved || t.status !== "resolved"));
    const facts = Array.isArray(entry.ledger.facts) ? entry.ledger.facts : [];
    const scenes = Array.isArray(entry.scenes) ? entry.scenes : [];
    return { threads, facts, scenes, person };
  }

  function getRecalledSet(entry, ch) {
    const lastUser = (ch?.messages || []).slice().reverse().find((m) => m && m.role === "user")?.text || "";
    const picks = NS.recall.fastRecall(entry.scenes || [], entry.ledger, ch?.messages || [], lastUser, entry.ledger.settings);
    return new Set(picks.map((x) => x.scene.scene_id));
  }

  // ---------------------------------------------------------
  // 인라인 편집기
  // ---------------------------------------------------------
  function renderThreadEditor(t) {
    const e = NS.core.escapeHtml;
    const cur = t || { kind: "pending", title: "", detail: "", deadline: "", unaware: [], status: "open" };
    return `
      <div class="um-editor">
        <div class="um-grid2">
          <div class="um-field">
            <label>분류</label>
            <select id="umEdThreadKind">
              ${NS.config.KIND_LIST.map((k) => `<option value="${k}" ${cur.kind === k ? "selected" : ""}>${NS.config.KIND_LABELS[k]}</option>`).join("")}
            </select>
          </div>
          <div class="um-field">
            <label>상태</label>
            <select id="umEdThreadStatus">
              <option value="open" ${cur.status !== "resolved" ? "selected" : ""}>진행 중</option>
              <option value="resolved" ${cur.status === "resolved" ? "selected" : ""}>끝남(해결됨)</option>
            </select>
          </div>
        </div>
        <div class="um-field">
          <label>내용 (제목)</label>
          <input id="umEdThreadTitle" value="${e(cur.title || "")}" placeholder="예: 오후 2시 대본 리딩 옆자리 지키기">
        </div>
        <div class="um-field">
          <label>세부 내용 (선택 · 압축 작성 권장)</label>
          <textarea id="umEdThreadDetail" style="min-height:60px" placeholder="예: 리딩 종료 후 귀가 동행">${e(cur.detail || "")}</textarea>
        </div>
        <div class="um-field">
          <label>기한/조건 (선택)</label>
          <input id="umEdThreadDeadline" value="${e(cur.deadline || "")}" placeholder="예: 오후 2시 리딩 전">
        </div>
        <div class="um-grid2">
          <div class="um-field">
            <label>아는 사람 (쉼표 구분, 선택)</label>
            <input id="umEdThreadAware" value="${e((Array.isArray(cur.aware) ? cur.aware : []).join(", "))}" placeholder="예: 한비서, 민지">
          </div>
          <div class="um-field">
            <label>모르는 사람 (쉼표 구분, 선택)</label>
            <input id="umEdThreadUnaware" value="${e((Array.isArray(cur.unaware) ? cur.unaware : []).join(", "))}" placeholder="예: 한정우, 박 대표">
          </div>
        </div>
        <div class="um-row">
          <div>${t?.id ? `<button type="button" class="um-btn danger" data-act="del-thread" data-id="${e(t.id)}">삭제</button>` : ""}</div>
          <div style="display:flex;gap:6px">
            <button type="button" class="um-btn" data-act="cancel-edit">취소</button>
            <button type="button" class="um-btn primary" data-act="save-thread" data-id="${e(t?.id || "")}">저장</button>
          </div>
        </div>
      </div>`;
  }

  function renderFactEditor(f) {
    const e = NS.core.escapeHtml;
    const defaultWho = focusPerson !== "__all__" ? focusPerson : "";
    const cur = f || { who: defaultWho, text: "" };
    return `
      <div class="um-editor">
        <div class="um-field">
          <label>특정 인물 전용 태그 (선택 · 공통/관계는 비워 두기)</label>
          <input id="umEdFactWho" value="${e(cur.who || "")}" placeholder="예: 이도하 (비우면 공통)">
        </div>
        <div class="um-field">
          <label>핵심 사실</label>
          <textarea id="umEdFactText" style="min-height:66px" placeholder="예: 이도하는 매운 걸 못 먹는다 / 두 사람은 비밀 연애 중">${e(cur.text || "")}</textarea>
        </div>
        <div class="um-row">
          <div>${f?.id ? `<button type="button" class="um-btn danger" data-act="del-fact" data-id="${e(f.id)}">삭제</button>` : ""}</div>
          <div style="display:flex;gap:6px">
            <button type="button" class="um-btn" data-act="cancel-edit">취소</button>
            <button type="button" class="um-btn primary" data-act="save-fact" data-id="${e(f?.id || "")}">저장</button>
          </div>
        </div>
      </div>`;
  }

  function renderSceneEditor(s) {
    const e = NS.core.escapeHtml;
    const cur = s || { title: "", time_label: "", place: "", summary: "", events: [], keywords: [] };
    return `
      <div class="um-editor">
        <div class="um-field">
          <label>장면 제목</label>
          <input id="umEdSceneTitle" value="${e(cur.title || "")}" placeholder="예: 비 오는 밤 옥상 화해">
        </div>
        <div class="um-grid2">
          <div class="um-field">
            <label>날짜/시간</label>
            <input id="umEdSceneTime" value="${e(cur.time_label || "")}" placeholder="예: 2025년 6월 18일 11:42">
          </div>
          <div class="um-field">
            <label>장소</label>
            <input id="umEdScenePlace" value="${e(cur.place || "")}" placeholder="예: 제작사 본사 7층">
          </div>
        </div>
        <div class="um-field">
          <label>요약</label>
          <textarea id="umEdSceneSummary" placeholder="장면의 핵심 사건">${e(cur.summary || "")}</textarea>
        </div>
        <div class="um-field">
          <label>세부 사건 (한 줄에 하나)</label>
          <textarea id="umEdSceneEvents" style="min-height:66px">${e((cur.events || []).join("\n"))}</textarea>
        </div>
        <div class="um-field">
          <label>원문 대사 인용 (한 줄에 하나: 화자|청자|대사)</label>
          <textarea id="umEdSceneQuotes" style="min-height:58px" placeholder="예: 이도하|차유건|다신 도망가지 마">${e((cur.quotes || []).map((q) => `${q.by || ""}|${q.to || ""}|${q.text || ""}`).join("\n"))}</textarea>
        </div>
        <div class="um-field">
          <label>인물별 기억 정도 (한 줄에 하나: 인물|full·partial·none|내용)</label>
          <textarea id="umEdSceneRecols" style="min-height:58px" placeholder="예: 한정우|none|술에 취해 기억 못 함">${e((cur.recollections || []).map((r) => `${r.who || ""}|${r.remembers || "full"}|${r.kept || r.text || ""}`).join("\n"))}</textarea>
        </div>
        <div class="um-field">
          <label>검색 키워드 (쉼표로 구분)</label>
          <input id="umEdSceneKeywords" value="${e((cur.keywords || []).join(", "))}" placeholder="예: 옥상, 반지, 화해">
        </div>
        <div class="um-row">
          <div>${s?.scene_id ? `<button type="button" class="um-btn danger" data-act="del-scene" data-id="${e(s.scene_id)}">삭제</button>` : ""}</div>
          <div style="display:flex;gap:6px">
            <button type="button" class="um-btn" data-act="cancel-edit">취소</button>
            <button type="button" class="um-btn primary" data-act="save-scene" data-id="${e(s?.scene_id || "")}">저장</button>
          </div>
        </div>
      </div>`;
  }

  // ---------------------------------------------------------
  // 뷰 렌더링: 기억(유니챗 스타일) / 관리
  // ---------------------------------------------------------
  function renderMemoryView(c, ch, persona, entry) {
    const e = NS.core.escapeHtml;
    const people = buildPeopleList(c, persona);
    if (focusPerson !== "__all__" && !people.some((p) => p.name === focusPerson)) {
      focusPerson = "__all__";
    }
    const currentPersonObj = people.find((p) => p.name === focusPerson) || null;
    const recalledSet = getRecalledSet(entry, ch);
    const { threads, facts, scenes } = filterByPerson(entry, focusPerson);
    const relations = Array.isArray(entry.ledger.settings?.relations) ? entry.ledger.settings.relations : [];
    const mainNames = new Set([String(c?.name || "").trim(), String(persona?.name || "").trim()].filter(Boolean));

    const visibleScenes = onlyRecalled ? scenes.filter((s) => recalledSet.has(s.scene_id)) : scenes;
    const shownScenes = expandScenes ? visibleScenes.slice().reverse() : visibleScenes.slice().reverse().slice(0, 5);
    const recalledInView = scenes.filter((s) => recalledSet.has(s.scene_id)).length;

    const peopleHtml = `
      <div class="um-people-bar">
        <button type="button" class="um-person ${focusPerson === "__all__" ? "active" : ""}" data-person="__all__">
          <span class="um-avatar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>
          <span class="um-person-name">전체</span>
        </button>
        ${people.map((p) => `
          <button type="button" class="um-person ${focusPerson === p.name ? "active" : ""}" data-person="${e(p.name)}">
            <span class="um-avatar">${p.img ? `<img src="${e(p.img)}" alt="${e(p.name)}">` : e(p.name.charAt(0))}</span>
            <span class="um-person-name">${e(p.name)}</span>
          </button>`).join("")}
        <button type="button" class="um-help-btn" data-act="toggle-tip" title="캐시·기억 방식 안내">?</button>
      </div>`;

    const tipHtml = showCacheTip
      ? `<div class="um-info">
          <b>전체</b>: 관계 · 진행 중인 일(비밀 앎/모름 포함) · 지난 이야기만 모아 봅니다.<br>
          <b>캐릭터 / 페르소나</b>: 각자 고유 정보와 본인 관계만 깔끔하게 보여 줘요(중복 저장 없음).<br>
          아무 항목이나 누르면 바로 수정·삭제할 수 있어요.
        </div>`
      : "";

    const renderRelationListHtml = (list, defaultA = "") => {
      const rows = list.map((r) => {
        if (editingItem?.type === "relation" && editingItem.id === r.id) return renderRelationEditor(r, defaultA);
        const arrow = r.dir === "one" ? "→" : "↔";
        return `
          <div class="um-fact-item" data-act="edit-relation" data-id="${e(r.id)}">
            <div class="um-fact-text"><b>${e(r.a)} ${arrow} ${e(r.b)}</b> <span style="color:#b8b8c9">· ${e(r.label)}</span></div>
          </div>`;
      }).join("");
      return rows;
    };

    // 캐릭터/페르소나 탭 전용 뷰 (전체 메뉴 완전 제외 · 본인 정보 + 본인 관계만)
    if (currentPersonObj) {
      const pName = currentPersonObj.name;
      const myFacts = facts.filter((f) => String(f.who || "").trim() === pName);
      const myRelations = relations.filter((r) => String(r.a || "").trim() === pName || String(r.b || "").trim() === pName);
      const myFactsHtml = myFacts.map((f) => {
        if (editingItem?.type === "fact" && editingItem.id === f.id) return renderFactEditor(f);
        return `
          <div class="um-fact-item" data-act="edit-fact" data-id="${e(f.id)}">
            <div class="um-fact-text">${e(f.text)}</div>
          </div>`;
      }).join("");
      const myRelHtml = renderRelationListHtml(myRelations, pName);
      const pPlaceholder = `예) ${pName}는 매운 걸 못 먹어 / ${pName}↔○○ 관계`;
      return `
        ${peopleHtml}
        <div class="um-scroll">
          ${tipHtml}
          <section class="um-sec">
            <div class="um-sec-head">
              <span class="um-sec-title">${e(pName)} 정보 <span class="um-sec-count">${myFacts.length}</span></span>
              <div class="um-sec-actions">
                <button type="button" class="um-pill-btn" data-act="inline-add-fact">＋ 추가</button>
              </div>
            </div>
            ${editingItem?.type === "fact" && editingItem.id === "__new__" ? renderFactEditor(null) : ""}
            ${myFacts.length
              ? `<div class="um-card">${myFactsHtml}</div>`
              : (editingItem?.type === "fact" && editingItem.id === "__new__" ? "" : `<div class="um-empty">${e(pName)}의 개인 설정·습관·건강 같은 정보가 아직 없어요.</div>`)}
          </section>

          <section class="um-sec">
            <div class="um-sec-head">
              <span class="um-sec-title">${e(pName)}의 관계 <span class="um-sec-count">${myRelations.length}</span></span>
              <div class="um-sec-actions">
                <button type="button" class="um-pill-btn" data-act="inline-add-relation">＋ 추가</button>
              </div>
            </div>
            ${editingItem?.type === "relation" && editingItem.id === "__new__" ? renderRelationEditor(null, pName) : ""}
            ${myRelations.length
              ? `<div class="um-card">${myRelHtml}</div>`
              : (editingItem?.type === "relation" && editingItem.id === "__new__" ? "" : `<div class="um-empty">${e(pName)}와 연결된 관계가 아직 없어요. (저장소는 전체 탭의 관계와 같아요)</div>`)}
          </section>
        </div>

        <div class="um-fix-bar">
          <div class="um-fix-label">틀렸거나 빠진 게 있으면 알려 주세요</div>
          <div class="um-fix-capsule">
            <input type="text" id="umQuickFixInput" class="um-fix-input" placeholder="${e(pPlaceholder)}" ${correctBusy ? "disabled" : ""} autocomplete="off">
            <button type="button" id="umQuickFixBtn" class="um-fix-send ready" data-act="quick-fix" ${correctBusy ? "disabled" : ""} title="적용">${correctBusy ? "…" : "↑"}</button>
          </div>
        </div>
      `;
    }

    const personHeadHtml = "";

    // 1) 진행 중인 일 (종류별 묶음 표시: 미해결 일 / 비밀·단서 / 현재 상태 / 약속 / 감정)
    const groupOrder = NS.core.THREAD_GROUP_ORDER || ["pending", "secret", "state", "promise", "emotion"];
    const groupedThreads = new Map();
    for (const k of groupOrder) groupedThreads.set(k, []);
    for (const t of threads) {
      const k = groupedThreads.has(t.kind) ? t.kind : "pending";
      groupedThreads.get(k).push(t);
    }
    const nonEmptyGroups = groupOrder
      .map((k) => ({ kind: k, label: NS.config.KIND_LABELS[k] || k, items: groupedThreads.get(k) }))
      .filter((g) => g.items.length > 0);
    const perGroupCap = nonEmptyGroups.length <= 1 ? 3 : 2;
    let hiddenThreadsCount = 0;

    const renderThreadRow = (t) => {
      if (editingItem?.type === "thread" && editingItem.id === t.id) return renderThreadEditor(t);
      const isRes = t.status === "resolved";
      const isSecret = t.kind === "secret" && !isRes;
      const metaParts = [];
      if (t.title && t.detail) metaParts.push(`<span>${e(t.detail)}</span>`);
      if (t.deadline) metaParts.push(`<span class="um-meta-chip">◷ ${e(t.deadline)}</span>`);
      if (Array.isArray(t.aware) && t.aware.length) metaParts.push(`<span class="um-meta-chip aware">✓ 앎: ${e(t.aware.join(", "))}</span>`);
      if (Array.isArray(t.unaware) && t.unaware.length) metaParts.push(`<span class="um-meta-chip secret">🔒 모름: ${e(t.unaware.join(", "))}</span>`);
      return `
        <div class="um-thread-row ${isRes ? "is-resolved" : ""}">
          <button type="button" class="um-check-btn ${isRes ? "done" : (isSecret ? "secret" : "")}" data-act="toggle-thread" data-id="${e(t.id)}" title="${isRes ? "다시 열기" : "끝남 처리"}">
            ${isRes ? "✓" : (isSecret ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>` : "")}
          </button>
          <div class="um-thread-body" data-act="edit-thread" data-id="${e(t.id)}">
            <div class="um-thread-text">${e(t.title || t.detail)}</div>
            ${metaParts.length ? `<div class="um-thread-meta">${metaParts.join("")}</div>` : ""}
          </div>
        </div>`;
    };

    const threadGroupsHtml = nonEmptyGroups.map((g) => {
      const isCollapsed = collapsedThreadKinds.has(g.kind);
      return `
        <div class="um-group${isCollapsed ? " is-collapsed" : ""}">
          <div class="um-subsec-head is-toggle" data-act="toggle-thread-kind" data-kind="${e(g.kind)}" role="button" aria-expanded="${isCollapsed ? "false" : "true"}">
            <span class="um-subsec-title"><span class="um-kind-badge ${e(g.kind)}" style="margin-right:0">${e(g.label)}</span></span>
            <span class="um-subsec-count">${g.items.length} ${isCollapsed ? "›" : "⌄"}</span>
          </div>
          ${isCollapsed ? "" : g.items.map(renderThreadRow).join("")}
        </div>`;
    }).join("");
    const allKindsCollapsed = nonEmptyGroups.length > 0 && nonEmptyGroups.every((g) => collapsedThreadKinds.has(g.kind));

    // 2) 전체 탭의 기타 메모 (이전 600턴 요약 등에서 메인 캐릭터/페르소나 외로 분류된 기존 항목 보존용)
    const legacyFacts = facts.filter((f) => !mainNames.has(String(f.who || "").trim()));
    const factListCap = 8;
    const shownFacts = expandFacts ? legacyFacts : legacyFacts.slice(0, factListCap);
    const hiddenFactsCount = Math.max(0, legacyFacts.length - shownFacts.length);
    const factsHtml = shownFacts.map((f) => {
      if (editingItem?.type === "fact" && editingItem.id === f.id) return renderFactEditor(f);
      const who = String(f.who || "").trim();
      const showTag = who && who !== "공통";
      return `
        <div class="um-fact-item" data-act="edit-fact" data-id="${e(f.id)}">
          <div class="um-fact-text">${showTag ? `<span class="um-fact-tag">${e(who)}</span>` : ""}${e(f.text)}</div>
        </div>`;
    }).join("");
    const allRelHtml = renderRelationListHtml(relations, c?.name || "");

    // 3) 지난 이야기 (키워드 검색 필터 지원)
    const sf = sceneFilter.trim().toLowerCase();
    const filteredScenes = sf
      ? visibleScenes.filter((s) => `${s.title} ${s.place} ${s.time_label} ${s.summary} ${(s.events || []).join(" ")} ${(s.keywords || []).join(" ")}`.toLowerCase().includes(sf))
      : visibleScenes;
    const shownScenesFinal = expandScenes ? filteredScenes.slice().reverse() : filteredScenes.slice().reverse().slice(0, 5);
    const scenesHtml = shownScenesFinal.map((s) => {
      if (editingItem?.type === "scene" && editingItem.id === s.scene_id) return renderSceneEditor(s);
      const isRecalled = recalledSet.has(s.scene_id);
      const turnLabel = s.start_index != null && s.end_index != null
        ? `${s.start_index}–${s.end_index}번 메시지`
        : (s.source === "import" ? "요약 가져옴" : (s.source === "manual" ? "직접 작성" : "지난 기록"));
      return `
        <div class="um-scene-card" data-act="edit-scene" data-id="${e(s.scene_id)}">
          <div class="um-scene-range">
            <span>${e(turnLabel)}${s.place ? ` · ${e(s.place)}` : ""}</span>
            ${isRecalled ? `<span class="um-recalled-badge">떠오름</span>` : ""}
          </div>
          <div class="um-scene-title">${s.time_label ? `<span class="um-scene-time">${e(s.time_label)}</span>` : ""}${e(s.title)}</div>
          ${s.summary ? `<div class="um-scene-text">${e(s.summary)}</div>` : ""}
          ${Array.isArray(s.events) && s.events.length ? `<ul class="um-scene-events">${s.events.slice(0, 4).map((ev) => `<li>${e(ev)}</li>`).join("")}</ul>` : ""}
          ${Array.isArray(s.quotes) && s.quotes.length ? `<div style="display:flex;flex-direction:column;gap:3px;padding:6px 8px;border-left:2px solid #7f5fd0;background:#191624;border-radius:6px">${s.quotes.slice(0, 3).map((q) => `<div style="font-size:12px;color:#e6dcff">"${e(q.text)}"${q.by ? ` <span style="color:#9a90b8">· ${e(q.by)}${q.to ? `→${e(q.to)}` : ""}</span>` : ""}</div>`).join("")}</div>` : ""}
          ${Array.isArray(s.recollections) && s.recollections.length ? `<div class="um-kw-row">${s.recollections.slice(0, 4).map((r) => `<span class="um-meta-chip ${r.remembers === "none" ? "secret" : ""}">${e(r.who)} · ${r.remembers === "none" ? "기억못함" : (r.remembers === "partial" ? "흐릿" : "온전")}${r.kept || r.text ? `: ${e((r.kept || r.text).slice(0, 22))}` : ""}</span>`).join("")}</div>` : ""}
          ${Array.isArray(s.keywords) && s.keywords.length ? `<div class="um-kw-row">${s.keywords.slice(0, 8).map((k) => `<span class="um-kw">#${e(k)}</span>`).join("")}</div>` : ""}
        </div>`;
    }).join("");

    const scenesHeading = currentPersonObj ? `${currentPersonObj.name}의 지난 이야기` : "지난 이야기";
    const placeholder = currentPersonObj
      ? `예) ${currentPersonObj.name}은(는) 매운 걸 못 먹어`
      : "예) 차유건은 소파가 아니라 ○○이야";

    const conflicts = (focusPerson === "__all__" && NS.conflicts?.detectConflicts)
      ? NS.conflicts.detectConflicts(entry.ledger.facts || [], entry.ledger.settings?.dismissedConflicts || [])
      : [];
    const conflictsHtml = conflicts.length
      ? `<div class="um-alert" style="background:#312617;border-color:#8a6831;color:#ffe1a8">
          <div style="font-weight:700;margin-bottom:6px">기억 충돌 감지 ${conflicts.length}건 (AI 호출 없음)</div>
          ${conflicts.slice(0, 3).map((cf) => `
            <div style="font-size:12px;line-height:1.45;padding:6px 0;border-top:1px solid rgba(255,225,168,0.16)">
              <b>${e(cf.who)}</b> · ${e(cf.reason)}<br>
              • ${e(cf.a.text)}<br>• ${e(cf.b.text)}
              <div style="display:flex;gap:6px;margin-top:5px">
                <button type="button" class="um-pill-btn" data-act="edit-fact" data-id="${e(cf.b.id)}">수정</button>
                <button type="button" class="um-pill-btn" data-act="dismiss-conflict" data-key="${e(cf.key)}">무시</button>
              </div>
            </div>`).join("")}
        </div>`
      : "";

    return `
      ${peopleHtml}
      <div class="um-scroll">
        ${tipHtml}
        ${conflictsHtml}
        ${personHeadHtml}

        <section class="um-sec">
          <div class="um-sec-head">
            <span class="um-sec-title">진행 중인 일 <span class="um-sec-count">${threads.length}</span></span>
            <div class="um-sec-actions">
              <button type="button" class="um-pill-btn ${showResolved ? "active" : ""}" data-act="toggle-resolved">${showResolved ? "해결됨 숨김" : "해결됨"}</button>
              ${nonEmptyGroups.length
                ? `<button type="button" class="um-pill-btn" data-act="expand-threads">${allKindsCollapsed ? "전체 펼침" : "전체 접기"}</button>`
                : ""}
              <button type="button" class="um-pill-btn" data-act="inline-add-thread">＋ 추가</button>
            </div>
          </div>
          ${editingItem?.type === "thread" && editingItem.id === "__new__" ? renderThreadEditor(null) : ""}
          ${nonEmptyGroups.length
            ? `<div class="um-thread-groups">${threadGroupsHtml}</div>`
            : (editingItem?.type === "thread" && editingItem.id === "__new__" ? "" : `<div class="um-empty">아직 진행 중인 일이 없어요. [＋ 추가] 또는 하단 입력창으로 추가해 보세요.</div>`)}
        </section>

        <section class="um-sec">
          <div class="um-sec-head">
            <span class="um-sec-title">관계 <span class="um-sec-count">${relations.length}</span></span>
            <div class="um-sec-actions">
              <button type="button" class="um-pill-btn" data-act="inline-add-relation">＋ 추가</button>
            </div>
          </div>
          ${editingItem?.type === "relation" && editingItem.id === "__new__" ? renderRelationEditor(null, c?.name || "") : ""}
          ${relations.length
            ? `<div class="um-card">${allRelHtml}</div>`
            : (editingItem?.type === "relation" && editingItem.id === "__new__" ? "" : `<div class="um-empty">아직 정리된 관계가 없어요. [＋ 추가] 또는 하단 입력창으로 추가할 수 있어요.</div>`)}
        </section>

        ${legacyFacts.length ? `
        <section class="um-sec">
          <div class="um-sec-head">
            <span class="um-sec-title">기타 메모 (이전 분류) <span class="um-sec-count">${legacyFacts.length}</span></span>
            <div class="um-sec-actions">
              ${(hiddenFactsCount > 0 || (expandFacts && legacyFacts.length > factListCap))
                ? `<button type="button" class="um-pill-btn" data-act="expand-facts">${expandFacts ? "접기" : `+${hiddenFactsCount}개`}</button>`
                : ""}
            </div>
          </div>
          <div class="um-card">${factsHtml}</div>
          <div class="um-muted" style="padding:0 2px">이전에 가져온 항목 중 인물 탭에 속하지 않는 기록이에요. 눌러서 캐릭터·페르소나 이름으로 옮기거나 삭제할 수 있어요.</div>
        </section>` : ""}

        <section class="um-sec">
          <div class="um-sec-head">
            <span class="um-sec-title">${e(scenesHeading)} <span class="um-sec-count">${filteredScenes.length}</span></span>
            <div class="um-sec-actions">
              <button type="button" class="um-pill-btn ${onlyRecalled ? "active" : ""}" data-act="toggle-recalled">떠오름 ${recalledInView}</button>
              <button type="button" class="um-pill-btn" data-act="inline-add-scene">＋ 추가</button>
            </div>
          </div>
          ${editingItem?.type === "scene" && editingItem.id === "__new__" ? renderSceneEditor(null) : ""}
          ${visibleScenes.length > 0 ? `<input type="text" id="umSceneSearch" class="um-search-input" value="${e(sceneFilter)}" placeholder="장면 제목·키워드·장소 검색…">` : ""}
          ${shownScenesFinal.length
            ? `${scenesHtml}
               ${filteredScenes.length > 5 ? `<div class="um-group"><button type="button" class="um-expand-row" style="border-top:none" data-act="expand-scenes"><span>${expandScenes ? "접기" : `${filteredScenes.length - 5}개 더 보기`}</span><span>${expandScenes ? "⌃" : "⌄"}</span></button></div>` : ""}`
            : (editingItem?.type === "scene" && editingItem.id === "__new__" ? "" : `<div class="um-empty">${onlyRecalled ? "현재 대화와 맞물려 떠오른 과거 기억이 없어요." : (sf ? "검색 조건에 맞는 장면이 없어요." : "저장된 지난 이야기가 없어요. [설정 → 기존 요약에서 가져오기]로 바로 채울 수 있어요.")}</div>`)}
        </section>
      </div>

      <div class="um-fix-bar">
        <div class="um-fix-label">틀렸거나 빠진 게 있으면 알려 주세요</div>
        <div class="um-fix-capsule">
          <input type="text" id="umQuickFixInput" class="um-fix-input" placeholder="${e(placeholder)}" ${correctBusy ? "disabled" : ""} autocomplete="off">
          <button type="button" id="umQuickFixBtn" class="um-fix-send ready" data-act="quick-fix" ${correctBusy ? "disabled" : ""} title="적용">${correctBusy ? "…" : "↑"}</button>
        </div>
      </div>
    `;
  }

  function renderModelSelectOptions(s) {
    const e = NS.core.escapeHtml;
    const conns = NS.config.getSelectableConnections();
    const selectedId = (s.modelId && conns.some((x) => x.id === s.modelId))
      ? s.modelId
      : NS.config.findBestDefaultConnectionId();
    if (!conns.length) return `<option value="">사용 가능한 모델 연결이 없습니다.</option>`;
    return conns.map((x) => `<option value="${e(x.id)}" ${selectedId === x.id ? "selected" : ""}>${e(x.name || x.model)} · ${e(x.model)}${x.key ? "" : " (Key 필요)"}</option>`).join("");
  }

  function renderNotesTab(c, ch, persona, entry) {
    const e = NS.core.escapeHtml;
    const s = entry.ledger.settings;
    const chapters = Array.isArray(s.chapters) ? s.chapters : [];
    const trackers = Array.isArray(s.trackers) ? s.trackers : [];
    const places = Array.isArray(s.places) ? s.places : [];
    const keepsakes = Array.isArray(s.keepsakes) ? s.keepsakes : [];
    const notebook = Array.isArray(s.notebook) ? s.notebook : [];
    const orderOpts = { charName: c?.name || "", personaName: persona?.name || "" };

    const renderMiniList = (items, kind, fmt) => items.length
      ? `<div class="um-note-scroll"><div class="um-group">${items.map((it) => `
          <div class="um-person-chip-row">
            <div style="min-width:0;flex:1;font-size:12.6px;color:#e8e6f0;line-height:1.45;cursor:pointer" data-act="edit-extra" data-kind="${kind}" data-id="${e(it.id)}" title="눌러서 수정">${fmt(it)}</div>
            <button type="button" class="um-btn danger" style="padding:4px 9px;font-size:11.5px" data-act="del-extra" data-kind="${kind}" data-id="${e(it.id)}">삭제</button>
          </div>`).join("")}</div></div>`
      : `<div class="um-empty" style="padding:14px 12px">아직 저장된 항목이 없어요.</div>`;

    const renderGroupedExtras = (items, kind, mapItem) => {
      if (!items.length) return `<div class="um-empty" style="padding:14px 12px">아직 저장된 항목이 없어요.</div>`;
      const groups = NS.core.groupFactsByPerson(items.map(mapItem), orderOpts);
      return `<div class="um-note-scroll"><div class="um-thread-groups">${groups.map((g) => `
        <div class="um-group">
          <div class="um-subsec-head">
            <span class="um-subsec-title">${e(g.label)}</span>
            <span class="um-subsec-count">${g.items.length}</span>
          </div>
          ${g.items.map((it) => `
            <div class="um-person-chip-row">
              <div style="min-width:0;flex:1;font-size:12.6px;color:#e8e6f0;line-height:1.45;cursor:pointer" data-act="edit-extra" data-kind="${kind}" data-id="${e(it.id)}" title="눌러서 수정">- ${e(it.text)}</div>
              <button type="button" class="um-btn danger" style="padding:4px 9px;font-size:11.5px" data-act="del-extra" data-kind="${kind}" data-id="${e(it.id)}">삭제</button>
            </div>`).join("")}
        </div>`).join("")}</div></div>`;
    };

    const isEditingNote = Boolean(notePopupKind && notePopupEditId);
    const editingNoteItem = isEditingNote
      ? (Array.isArray(s[notePopupKind]) ? s[notePopupKind].find((x) => String(x?.id) === String(notePopupEditId)) : null)
      : null;
    const popupTitleMap = {
      chapters: "챕터",
      trackers: "트래커",
      places: "장소 기억",
      keepsakes: "소중한 물건",
      notebook: "인물 수첩 메모"
    };
    const latestSceneTime = (() => {
      const list = Array.isArray(entry.scenes) ? entry.scenes : [];
      for (let i = list.length - 1; i >= 0; i--) {
        const parsed = NS.core.parseShortDate?.(list[i]?.time_label || "");
        if (parsed) return NS.core.formatShortDate(parsed);
      }
      return "";
    })();
    const curN = editingNoteItem || {};
    const popupFields = notePopupKind === "chapters"
      ? `<div class="um-field"><label>챕터 제목</label><input id="umExChTitle" value="${e(curN.title || "")}" placeholder="예: 1장. 첫 만남"></div>
         <div class="um-field"><label>시간대 (선택)</label><input id="umExChTime" value="${e(curN.time_label || "")}" placeholder="예: 5/16 ~ 5/20"></div>
         <div class="um-field"><label>요약</label><textarea id="umExChSummary" style="min-height:80px" placeholder="챕터 요약">${e(curN.summary || "")}</textarea></div>`
      : notePopupKind === "trackers"
        ? `<div class="um-field"><label>이름</label><input id="umExTkLabel" value="${e(curN.label || "")}" placeholder="예: 대본 리딩"></div>
           <div class="um-field"><label>값</label><input id="umExTkVal" value="${e(curN.value || "")}" placeholder="예: D-7 / 4일째 / 기간"></div>
           <div class="um-grid2">
             <div class="um-field"><label>시작 · 기준 날짜</label><input id="umExTkDate" value="${e(curN.date || "")}" placeholder="예: 25/6/20부터"></div>
             <div class="um-field"><label>종료 날짜 (선택)</label><input id="umExTkEndDate" value="${e(curN.endDate || "")}" placeholder="예: 25/6/21"></div>
           </div>
           <div class="um-field"><label>상태</label>
             <select id="umExTkState">
               <option value="auto" ${!curN.state || curN.state === "auto" ? "selected" : ""}>자동 (날짜 기준)</option>
               <option value="expired" ${curN.state === "expired" ? "selected" : ""}>기한 지남 (수동)</option>
               <option value="active" ${curN.state === "active" ? "selected" : ""}>진행 중 (수동 유지)</option>
             </select>
           </div>`
        : notePopupKind === "places"
          ? `<div class="um-field"><label>장소명</label><input id="umExPlName" value="${e(curN.name || "")}" placeholder="예: 제작사 본사 7층"></div>
             <div class="um-field"><label>특징 · 변화</label><textarea id="umExPlDetail" style="min-height:70px" placeholder="장소에 대한 기억이나 변화">${e(curN.detail || "")}</textarea></div>`
          : notePopupKind === "keepsakes"
            ? `<div class="um-field"><label>소유자 (인물명)</label><input id="umExKsOwner" value="${e(curN.owner || "")}" placeholder="예: 이도하"></div>
               <div class="um-field"><label>물건명</label><input id="umExKsName" value="${e(curN.name || "")}" placeholder="예: 은반지"></div>
               <div class="um-field"><label>의미 · 출처</label><textarea id="umExKsDetail" style="min-height:66px" placeholder="어떤 의미가 담긴 물건인지">${e(curN.detail || "")}</textarea></div>`
            : notePopupKind === "notebook"
              ? `<div class="um-field"><label>인물명</label><input id="umExNbWho" value="${e(curN.who || "")}" placeholder="예: 이도하"></div>
                 <div class="um-field"><label>메모</label><textarea id="umExNbText" style="min-height:70px" placeholder="속마음 · 취향 · 다짐">${e(curN.text || "")}</textarea></div>`
              : "";

    const popupHtml = notePopupKind
      ? `<div class="um-note-popup-bg" data-act="close-note-popup">
           <div class="um-note-popup" onclick="event.stopPropagation()">
             <h4>${e(popupTitleMap[notePopupKind] || "항목")} ${editingNoteItem ? "수정" : "추가"}</h4>
             ${popupFields}
             <div class="um-row" style="justify-content:flex-end;margin-top:4px">
               <button type="button" class="um-btn" data-act="close-note-popup">취소</button>
               <button type="button" class="um-btn primary" data-act="add-extra" data-kind="${e(notePopupKind)}">저장</button>
             </div>
           </div>
         </div>`
      : "";

    return `<div class="um-scroll is-tab-top">
      <div class="um-info">트래커·장소·물건·인물 수첩은 <b>대화 기록 맨 뒤(동적 회상)</b>에 붙어 앞쪽 캐시를 깨지 않습니다.</div>

      <section class="um-sec">
        <div class="um-sec-head">
          <span class="um-sec-title">챕터 <span class="um-sec-count">${chapters.length}</span></span>
          <div class="um-sec-actions">
            <button type="button" class="um-pill-btn" data-act="build-chapters" ${foldBusy ? "disabled" : ""}>${foldBusy ? "묶는 중…" : "장면 챕터화"}</button>
          </div>
        </div>
        ${renderMiniList(chapters, "chapters", (cp) => `<b>${e(cp.title)}</b> <span class="um-muted">(${(cp.scene_ids || []).length}장면${cp.time_label ? ` · ${e(cp.time_label)}` : ""})</span><br><span class="um-muted">${e(cp.summary)}</span>`)}
      </section>

      <section class="um-sec">
        <div class="um-sec-head">
          <span class="um-sec-title">트래커 <span class="um-sec-count">${trackers.length}</span></span>
          <div class="um-sec-actions">
            ${(() => {
              const liveBase = NS.core.extractLatestDate ? NS.core.extractLatestDate(ch?.messages || [], entry.scenes || []) : latestSceneTime;
              const expCount = NS.core.isTrackerExpired ? trackers.filter((t) => NS.core.isTrackerExpired(t, liveBase)).length : 0;
              return expCount > 0 ? `<button type="button" class="um-pill-btn" style="border-color:#7e3a4e;color:#ffb8c9;background:#341c25" data-act="clear-expired-trackers">만료 정리 ${expCount}</button>` : "";
            })()}
            <button type="button" class="um-pill-btn" data-act="open-note-popup" data-kind="trackers">＋ 추가</button>
          </div>
        </div>
        ${(() => {
          const liveBase = NS.core.extractLatestDate ? NS.core.extractLatestDate(ch?.messages || [], entry.scenes || []) : latestSceneTime;
          return renderMiniList(trackers, "trackers", (t) => {
            const dt = NS.core.formatTrackerDateLabel ? NS.core.formatTrackerDateLabel(t, liveBase) : (t.date || "");
            const liveVal = NS.core.computeLiveTrackerValue ? NS.core.computeLiveTrackerValue(t, liveBase) : t.value;
            const expired = NS.core.isTrackerExpired ? NS.core.isTrackerExpired(t, liveBase) : false;
            return `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap${expired ? ";opacity:0.62" : ""}"><b>${e(t.label)}</b><span class="um-muted">· ${e(liveVal)}</span>${dt ? `<span class="um-meta-chip">◷ ${e(dt)}</span>` : ""}${expired ? `<span class="um-meta-chip secret">기한 지남</span>` : ""}</div>`;
          });
        })()}
      </section>

      <section class="um-sec">
        <div class="um-sec-head">
          <span class="um-sec-title">장소 기억 <span class="um-sec-count">${places.length}</span></span>
          <div class="um-sec-actions"><button type="button" class="um-pill-btn" data-act="open-note-popup" data-kind="places">＋ 추가</button></div>
        </div>
        ${renderMiniList(places, "places", (p) => `<b>${e(p.name)}</b> · ${e(p.detail)}`)}
      </section>

      <section class="um-sec">
        <div class="um-sec-head">
          <span class="um-sec-title">소중한 물건 <span class="um-sec-count">${keepsakes.length}</span></span>
          <div class="um-sec-actions"><button type="button" class="um-pill-btn" data-act="open-note-popup" data-kind="keepsakes">＋ 추가</button></div>
        </div>
        ${renderGroupedExtras(keepsakes, "keepsakes", (k) => ({ id: k.id, who: k.owner || "", text: `${k.name}: ${k.detail}` }))}
      </section>

      <section class="um-sec">
        <div class="um-sec-head">
          <span class="um-sec-title">인물 수첩 <span class="um-sec-count">${notebook.length}</span></span>
          <div class="um-sec-actions"><button type="button" class="um-pill-btn" data-act="open-note-popup" data-kind="notebook">＋ 추가</button></div>
        </div>
        ${renderGroupedExtras(notebook, "notebook", (n) => ({ id: n.id, who: n.who || "", text: n.text }))}
      </section>
    </div>${popupHtml}`;
  }

  function renderSettingsTab(c, ch, persona, entry) {
    const e = NS.core.escapeHtml;
    const s = entry.ledger.settings;
    const backBtn = `<button type="button" class="um-btn" data-act="manage-back" style="align-self:flex-start">‹ 설정으로 돌아가기</button>`;

    if (manageSection === "people") {
      const extracted = buildPeopleList(c, persona, entry).filter((p) => p.role === "등장인물");
      const rows = extracted.map((p) => {
        const factCount = (entry.ledger.facts || []).filter((f) => String(f.who || "").trim() === p.name).length;
        return `
          <div class="um-person-chip-row">
            <div class="um-person-chip-info">
              <span class="um-person-mini-av">${e(p.name.charAt(0))}</span>
              <div>
                <div style="font-size:13.5px;font-weight:700;color:#f3f2f8">${e(p.name)}</div>
                <div class="um-muted">등장인물 · 인물 정보 ${factCount}건</div>
              </div>
            </div>
            <button type="button" class="um-btn danger" data-act="del-person" data-name="${e(p.name)}">삭제</button>
          </div>`;
      }).join("");
      return `<div class="um-scroll is-tab-top">
        ${backBtn}
        <div class="um-muted">등장인물을 삭제하면 해당 인물과 연결된 인물 정보도 함께 삭제됩니다.</div>
        ${rows ? `<div class="um-group">${rows}</div>` : `<div class="um-empty">삭제 가능한 등장인물이 없어요.</div>`}
      </div>`;
    }

    if (manageSection === "import") {
      const sumEntry = ch?.id && c?.summaryByChat?.[ch.id];
      const existingSum = String(sumEntry?.body ?? c?.summary ?? c?.summaryConfig?.body ?? "");

      if (pendingImport) {
        return `<div class="um-scroll is-tab-top">
          ${backBtn}
          <div class="um-info">분류 완료! <b>장면 ${pendingImport.scenes.length}</b> · <b>관계 ${(pendingImport.relations || []).length}</b> · <b>진행 중인 일 ${pendingImport.threads.length}</b> · <b>개인 사실 ${pendingImport.facts.length}</b>${pendingImport.salvaged ? `<br><span style="color:#ffd88a">※ 응답 일부가 잘렸거나 JSON 문법 오류가 있어, 완성된 항목만 안전하게 복구했습니다.</span>` : ""}</div>
          ${(pendingImport.relations || []).map((r) => `<div class="um-scene-card"><div class="um-scene-title">관계 · ${e(r.a)} ${r.dir === "one" ? "→" : "↔"} ${e(r.b)}</div><div class="um-scene-text">${e(r.label)}</div></div>`).join("")}
          ${pendingImport.scenes.map((sc) => `<div class="um-scene-card"><div class="um-scene-title">${e(sc.title)}</div><div class="um-scene-text">${e(sc.summary)}</div></div>`).join("")}
          ${pendingImport.threads.map((t) => {
            const tags = [
              t.deadline ? `◷ ${e(t.deadline)}` : "",
              Array.isArray(t.aware) && t.aware.length ? `✓ 앎: ${e(t.aware.join(", "))}` : "",
              Array.isArray(t.unaware) && t.unaware.length ? `🔒 모름: ${e(t.unaware.join(", "))}` : ""
            ].filter(Boolean).join(" · ");
            return `<div class="um-scene-card"><div class="um-scene-title">${e(NS.config.KIND_LABELS[t.kind] || t.kind)} · ${e(t.title)}</div><div class="um-scene-text">${e(t.detail)}${tags ? `<br><span class="um-muted">${tags}</span>` : ""}</div></div>`;
          }).join("")}
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:#d6d6e2;cursor:pointer">
            <input type="checkbox" id="umMarkFolded" checked>
            현재 창(${s.windowTurns}턴) 이전 대화는 이미 반영된 것으로 표시
          </label>
          <div class="um-row">
            <button type="button" class="um-btn" data-act="import-cancel">취소</button>
            <button type="button" class="um-btn primary" data-act="import-commit" ${importBusy ? "disabled" : ""}>${importBusy ? "저장 중…" : "우주서재에 저장"}</button>
          </div>
        </div>`;
      }
      const cp = NS.importer.getCheckpointInfo?.();
      return `<div class="um-scroll is-tab-top">
        ${backBtn}
        <div class="um-muted">기존 요약/타임라인을 붙여넣으면 AI가 <b>지나간 이야기</b>와 <b>진행 중인 일 / 인물 정보</b>로 자동 분류합니다. (긴 요약은 약 9,000자씩 나눠 자동 저장하며 진행합니다.)<br>※ 기존 기억이 있을 때 가져오면 덮어쓰지 않고 뒤에 추가돼요. 새로 다시 채우려면 먼저 <b>설정 → 전체 비우기</b>를 눌러 주세요.</div>
        ${cp && cp.doneCount < cp.totalChunks ? `<div class="um-info">이전 분할 작업이 저장돼 있어요: <b>${cp.doneCount}/${cp.totalChunks}</b> 완료 (같은 텍스트로 다시 누르면 <b>${cp.doneCount + 1}번째부터 이어서</b> 진행됩니다.)</div>` : ""}
        <div class="um-field">
          <label>분류에 사용할 모델</label>
          <select id="umQuickModelSelect">${renderModelSelectOptions(s)}</select>
        </div>
        ${existingSum.trim() ? `<div class="um-row"><span class="um-muted">기존 요약 ${existingSum.length.toLocaleString()}자 감지됨</span><button type="button" class="um-btn" data-act="fill-existing-summary">기존 요약 불러오기</button></div>` : ""}
        <div class="um-field">
          <textarea id="umImportText" style="min-height:220px" placeholder="여기에 기존 요약본이나 타임라인을 붙여넣으세요..."></textarea>
        </div>
        <div class="um-row">
          <span class="um-muted">${statusMessage ? e(statusMessage) : ""}</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${NS.importer.getSavedRawImport?.() ? `<button type="button" class="um-btn" data-act="import-recover">직전 응답 복구(무료)</button>` : ""}
            <button type="button" class="um-btn primary" data-act="import-analyze" ${importBusy ? "disabled" : ""}>${importBusy ? "AI 분류 중…" : (cp && cp.doneCount < cp.totalChunks ? "이어서 분류하기" : "AI로 분류하기")}</button>
          </div>
        </div>
      </div>`;
    }

    // 통합 [설정] 화면 = ① 관리 영역(사용모델 / 상세설정 / 기존 요약 가져오기 / 등장인물 관리) + ② 미리보기 영역
    const conns = (typeof db !== "undefined" && Array.isArray(db.connections))
      ? db.connections.filter((x) => x && ["OpenRouter", "Google AI Studio"].includes(String(x.provider || "").trim()))
      : [];
    const stats = NS.vectors?.getStats ? NS.vectors.getStats(ch.id, entry.scenes || [], s, c) : { total: 0, indexed: 0, model: "", missingTable: false };
    const defEmbed = (s.embedConnectionId && conns.some((x) => x.id === s.embedConnectionId))
      ? s.embedConnectionId
      : (conns.find((x) => /gemini[\s_-]*3[\s_-]*flash/i.test(`${x.name || ""} ${x.model || ""}`))?.id || conns[0]?.id || "");
    const extractedCount = buildPeopleList(c, persona, entry).filter((p) => p.role === "등장인물").length;

    const stableText = NS.core.renderStableMemory(entry.ledger, { charName: c?.name || "", personaName: persona?.name || "" });
    const lastUser = previewQuery.trim()
      || (ch?.messages || []).slice().reverse().find((m) => m && m.role === "user")?.text
      || "";
    const recalled = NS.recall.fastRecall(entry.scenes || [], entry.ledger, ch?.messages || [], lastUser, s);
    const extras = typeof NS.recall.collectRecallExtras === "function"
      ? NS.recall.collectRecallExtras(s, ch?.messages || [], lastUser)
      : null;
    if (extras) extras.orderOpts = { charName: c?.name || "", personaName: persona?.name || "" };
    const recallText = NS.core.renderRecalledMemory(recalled.map((x) => x.scene), extras);
    const stableTok = estimateTokens(stableText);
    const recallTok = estimateTokens(recallText);
    const whyCards = recalled.map((row) => `
      <div class="um-why-card">
        <div class="um-why-head">
          <span>${e(row.scene.title)}</span>
          <span class="um-score">점수 ${row.score.toFixed(1)}</span>
        </div>
        ${Array.isArray(row.matched) && row.matched.length
          ? `<div class="um-kw-row">${row.matched.map((k) => `<span class="um-kw">#${e(k)}</span>`).join("")}</div>`
          : `<div class="um-muted">일치 키워드 정보 없음</div>`}
      </div>`).join("");

    return `<div class="um-scroll is-tab-top">
      <div class="um-sec-head"><span class="um-sec-title">관리</span></div>

      <div class="um-editor" style="gap:6px">
        <div class="um-field">
          <label>사용 모델 (정리 · 요약 분류 · 빠른 수정)</label>
          <select id="umQuickModelSelect">${renderModelSelectOptions(s)}</select>
        </div>
        <div class="um-muted">선택하면 바로 저장됩니다. (기본: Gemini 3 Flash)</div>
      </div>

      <div class="um-editor">
        <div class="um-sec-title" style="font-size:13.5px">상세 설정</div>
        <div class="um-grid2">
          <div class="um-field"><label>최근 대화 창 크기 (턴)</label><input id="umCfgWindow" type="number" min="5" max="200" value="${s.windowTurns}"></div>
          <div class="um-field"><label>자동 정리 최소 대기 (턴)</label><input id="umCfgThreshold" type="number" min="2" max="50" value="${s.foldThresholdTurns}"></div>
        </div>
        <div class="um-grid2">
          <div class="um-field"><label>최대 회상 장면 수</label><input id="umCfgMaxRecall" type="number" min="1" max="6" value="${s.maxRecallScenes}"></div>
          <div class="um-field">
            <label>회상 방식</label>
            <select id="umCfgRecallMode">
              <option value="fast" ${s.recallMode === "fast" ? "selected" : ""}>빠른 키워드 (무료)</option>
              <option value="embed" ${s.recallMode === "embed" ? "selected" : ""}>임베딩 의미 검색</option>
              <option value="hybrid" ${s.recallMode === "hybrid" ? "selected" : ""}>임베딩 + AI 하이브리드</option>
              <option value="model" ${s.recallMode === "model" ? "selected" : ""}>AI 목차 회상</option>
            </select>
          </div>
        </div>
        <div class="um-grid2">
          <div class="um-field">
            <label>임베딩 연결</label>
            <select id="umCfgEmbedConn">
              ${conns.length ? conns.map((x) => `<option value="${e(x.id)}" ${defEmbed === x.id ? "selected" : ""}>${e(x.name || x.provider)} (${e(x.provider)})${x.key ? "" : " · Key 필요"}</option>`).join("") : `<option value="">사용 가능한 연결 없음</option>`}
            </select>
          </div>
          <div class="um-field">
            <label>임베딩 모델 (비우면 기본값)</label>
            <input id="umCfgEmbedModel" value="${e(s.embedModel || "")}" placeholder="${e(stats.model || "qwen/qwen3-embedding-8b")}">
          </div>
        </div>
        <div class="um-row">
          <span class="um-muted">색인됨: <b>${stats.indexed} / ${stats.total}</b>장면${stats.missingTable ? " (⚠ SQL 필요)" : ""}</span>
          <div style="display:flex;gap:6px">
            <button type="button" class="um-btn" data-act="index-vectors" ${embedBusy ? "disabled" : ""}>${embedBusy ? "색인 중…" : "전체 색인"}</button>
            ${embedBusy ? `<button type="button" class="um-btn danger" data-act="stop-vectors">중지</button>` : ""}
          </div>
        </div>
        <div class="um-row">
          <span class="um-muted">마지막 정리: ${s.lastFoldedIndex >= 0 ? `#${s.lastFoldedIndex}까지` : "없음"}</span>
          <button type="button" class="um-btn primary" data-act="save-settings">설정 저장</button>
        </div>
        <div class="um-row" style="border-top:1px solid #2b2b36;padding-top:8px">
          <button type="button" class="um-btn primary" style="flex:1;justify-content:center;display:inline-flex" data-act="manual-fold" ${foldBusy ? "disabled" : ""}>${foldBusy ? "정리 중…" : "밀린 대화 전체 정리 (1턴~)"}</button>
          ${foldBusy ? `<button type="button" class="um-btn danger" data-act="stop-fold">중지</button>` : ""}
        </div>
        <div class="um-row" style="align-items:flex-end">
          <div class="um-field" style="flex:1">
            <label>최근 N턴만 정리</label>
            <input id="umFoldRecentTurns" type="number" min="5" max="2000" value="${e(recentFoldTurnsInput)}" placeholder="예: 80">
          </div>
          <button type="button" class="um-btn" data-act="manual-fold-recent" ${foldBusy ? "disabled" : ""}>최근 구간 정리</button>
        </div>
        ${statusMessage ? `<div class="um-muted" style="color:#d6c6ff">${e(statusMessage)}</div>` : ""}
      </div>

      <button type="button" class="um-menu-card" data-go="import">
        <div><b>기존 요약에서 가져오기</b><span>기존 타임라인을 붙여넣어 장면·장부로 자동 분류</span></div><span>›</span>
      </button>
      ${extractedCount > 0 ? `<button type="button" class="um-menu-card" data-go="people">
        <div><b>등장인물 관리</b><span>추출된 등장인물 ${extractedCount}명 삭제</span></div><span>›</span>
      </button>` : ""}
      <div class="um-card" style="border-color:#5b2b34">
        <div class="um-row" style="gap:10px;align-items:center">
          <div style="flex:1;min-width:0">
            <b style="color:#ff9aa5;font-size:13px">이 방 우주서재 전체 비우기</b>
            <div class="um-muted">기억·장면·수첩·트래커·챕터를 모두 비워요. 모델·창 크기 등 설정은 유지됩니다.</div>
          </div>
          <button type="button" class="um-btn danger" data-act="clear-room-memory" ${foldBusy || importBusy ? "disabled" : ""}>전체 비우기</button>
        </div>
      </div>
    </div>`;
  }

  function estimateTokens(text) {
    const t = String(text || "");
    if (!t) return 0;
    const wide = (t.match(/[가-힣ㄱ-ㅎㅏ-ㅣ\u3000-\u9fff]/g) || []).length;
    return Math.ceil(wide * 1.1 + (t.length - wide) / 4);
  }

  function renderPreviewView(c, ch, entry) {
    const e = NS.core.escapeHtml;
    const s = entry.ledger.settings;
    const { persona } = getActiveCtx();
    const stableText = NS.core.renderStableMemory(entry.ledger, {
      charName: c?.name || "",
      personaName: persona?.name || ""
    });
    const lastUser = previewQuery.trim()
      || (ch?.messages || []).slice().reverse().find((m) => m && m.role === "user")?.text
      || "";
    const recalled = NS.recall.fastRecall(entry.scenes || [], entry.ledger, ch?.messages || [], lastUser, s);
    const extras = typeof NS.recall.collectRecallExtras === "function"
      ? NS.recall.collectRecallExtras(s, ch?.messages || [], lastUser)
      : null;
    if (extras) extras.orderOpts = { charName: c?.name || "", personaName: persona?.name || "" };
    const recallText = NS.core.renderRecalledMemory(recalled.map((x) => x.scene), extras);
    const stableTok = estimateTokens(stableText);
    const recallTok = estimateTokens(recallText);

    const whyCards = recalled.map((row) => `
      <div class="um-why-card">
        <div class="um-why-head">
          <span>${e(row.scene.title)}</span>
          <span class="um-score">점수 ${row.score.toFixed(1)}</span>
        </div>
        ${Array.isArray(row.matched) && row.matched.length
          ? `<div class="um-kw-row">${row.matched.map((k) => `<span class="um-kw">#${e(k)}</span>`).join("")}</div>`
          : `<div class="um-muted">일치 키워드 정보 없음</div>`}
      </div>`).join("");

    return `
      <div class="um-scroll is-tab-top">
        <div class="um-stat-grid">
          <div class="um-stat"><b>~${stableTok.toLocaleString()}</b><span>고정 기억 토큰</span></div>
          <div class="um-stat"><b>~${recallTok.toLocaleString()}</b><span>동적 회상 토큰</span></div>
          <div class="um-stat"><b>${recalled.length}개</b><span>떠오른 장면</span></div>
        </div>

        <div class="um-sec">
          <div class="um-sec-head">
            <span class="um-sec-title" style="font-size:13.8px">회상 테스트 입력 <span class="um-sec-count">API 호출 없음</span></span>
            ${previewQuery ? `<button type="button" class="um-pill-btn" data-act="clear-preview-q">최근 대화로</button>` : ""}
          </div>
          <input type="text" id="umPreviewQuery" class="um-search-input" value="${e(previewQuery)}" placeholder="비워 두면 최근 대화 기준 · 예) 옥상 반지 기억해?">
        </div>

        <div class="um-sec">
          <div class="um-sec-head">
            <span class="um-sec-title" style="font-size:14px">① 고정 기억 <span class="um-sec-count">history 앞 · 캐시 유지</span></span>
            <button type="button" class="um-pill-btn" data-act="copy-stable">복사</button>
          </div>
          <div class="um-preview">${e(stableText || "(현재 주입되는 고정 기억이 없어요.)")}</div>
        </div>

        <div class="um-sec">
          <div class="um-sec-head">
            <span class="um-sec-title" style="font-size:14px">② 동적 회상 <span class="um-sec-count">history 뒤 · 캐시 보존</span></span>
            <button type="button" class="um-pill-btn" data-act="copy-recall">복사</button>
          </div>
          ${whyCards ? `<div style="display:flex;flex-direction:column;gap:6px">${whyCards}</div>` : ""}
          <div class="um-preview">${e(recallText || "(현재 대화와 키워드가 맞는 과거 장면이 없어요.)")}</div>
        </div>

        <div class="um-info">
          ① <b>고정 기억</b>은 장면 접기·장부 수정 때만 바뀌어 프롬프트 캐시 구간에 안전하게 남습니다.<br>
          ② <b>동적 회상</b>은 대화 기록 맨 뒤, 방금 보낸 메시지 직전에 붙기 때문에 매 턴 바뀌어도 앞쪽 캐시가 깨지지 않습니다.
        </div>
      </div>`;
  }

  function renderModal() {
    const sheet = document.getElementById("ujoo-mem-sheet");
    if (!sheet) return;
    const e = NS.core.escapeHtml;
    const { c, ch, persona } = getActiveCtx();

    // 같은 화면 내 재렌더링(수정/체크/펼치기 등)일 때 스크롤 위치 유지
    const renderKey = `${ch?.id || ""}::${mainView}::${manageSection}`;
    const keepScroll = renderKey === lastRenderKey;
    const prevScrollEl = sheet.querySelector(".um-scroll");
    const prevPeopleEl = sheet.querySelector(".um-people-bar");
    const savedScrollTop = keepScroll && prevScrollEl ? prevScrollEl.scrollTop : 0;
    const savedPeopleLeft = keepScroll && prevPeopleEl ? prevPeopleEl.scrollLeft : 0;

    let body = "";
    let isEnabled = true;
    if (!c || !ch) {
      body = `<div class="um-scroll"><div class="um-empty">대화방을 먼저 열어 주세요.</div></div>`;
    } else {
      const entry = NS.db.getCached(ch.id);
      if (!entry || (!entry.loaded && !entry.error)) {
        body = `<div class="um-scroll"><div class="um-empty">우주서재 기억을 불러오는 중…</div></div>`;
      } else if (entry.error) {
        body = `<div class="um-scroll"><div class="um-alert">${e(entry.error)}</div><button type="button" class="um-btn" data-act="retry-load">다시 시도</button></div>`;
      } else {
        isEnabled = entry.ledger.settings.enabled !== false;
        body = mainView === "memory"
          ? renderMemoryView(c, ch, persona, entry)
          : mainView === "notes"
            ? renderNotesTab(c, ch, persona, entry)
            : mainView === "preview"
              ? renderPreviewView(c, ch, entry)
              : renderSettingsTab(c, ch, persona, entry);
      }
    }

    sheet.innerHTML = `
      <div class="um-topbar">
        <button type="button" class="um-master-toggle ${isEnabled ? "on" : ""}" id="umMasterToggle" data-act="toggle-master" role="switch" aria-checked="${isEnabled}" aria-label="우주서재 사용 토글" title="${isEnabled ? "우주서재 끄기" : "우주서재 켜기"}">
          <span class="um-switch"></span>
        </button>
        <div class="um-top-tabs">
          <button type="button" class="um-top-tab ${mainView === "memory" ? "active" : ""}" data-main="memory">기억</button>
          <button type="button" class="um-top-tab ${mainView === "notes" ? "active" : ""}" data-main="notes">수첩</button>
          <button type="button" class="um-top-tab ${mainView === "preview" ? "active" : ""}" data-main="preview">미리보기</button>
          <button type="button" class="um-top-tab ${mainView === "settings" ? "active" : ""}" data-main="settings">설정</button>
        </div>
        <button type="button" class="um-close-x" data-act="close" aria-label="닫기">✕</button>
      </div>
      ${!isEnabled ? `<div class="um-disabled-banner">우주서재가 꺼져 있어요 · 왼쪽 위 토글을 켜면 다시 사용할 수 있어요.</div>` : ""}
      <div class="${isEnabled ? "" : "um-body-disabled"}" style="position:relative;${isEnabled ? "flex:1;min-height:0;display:flex;flex-direction:column" : ""}">${body}</div>
    `;
    lastRenderKey = renderKey;
    if (keepScroll) {
      const nextScrollEl = sheet.querySelector(".um-scroll");
      const nextPeopleEl = sheet.querySelector(".um-people-bar");
      if (nextScrollEl) nextScrollEl.scrollTop = savedScrollTop;
      if (nextPeopleEl) nextPeopleEl.scrollLeft = savedPeopleLeft;
    }
    bindEvents(c, ch);
  }

  function bindEvents(c, ch) {
    const sheet = document.getElementById("ujoo-mem-sheet");
    if (!sheet) return;
    const entry = ch ? NS.db.getCached(ch.id) : null;

    sheet.querySelectorAll("[data-main]").forEach((el) => {
      el.addEventListener("click", () => {
        mainView = el.dataset.main;
        editingItem = null;
        notePopupKind = "";
        manageSection = "menu";
        renderModal();
      });
    });

    sheet.querySelectorAll("[data-person]").forEach((el) => {
      el.addEventListener("click", () => {
        focusPerson = el.dataset.person;
        editingItem = null;
        onlyRecalled = false;
        expandThreads = false;
        expandFacts = false;
        expandScenes = false;
        renderModal();
      });
    });

    sheet.querySelectorAll("[data-go]").forEach((el) => {
      el.addEventListener("click", () => {
        manageSection = el.dataset.go;
        statusMessage = "";
        renderModal();
      });
    });

    const quickModelSel = sheet.querySelector("#umQuickModelSelect");
    if (quickModelSel && ch && entry) {
      quickModelSel.addEventListener("change", async (ev) => {
        try {
          const nextSettings = NS.config.normalizeSettings({
            ...entry.ledger.settings,
            modelId: ev.target.value || ""
          });
          await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: nextSettings });
          showNotice("사용 모델을 저장했어요.");
        } catch (err) {
          showNotice(err?.message || "모델 저장 실패", true);
        }
      });
    }

    const fixInput = sheet.querySelector("#umQuickFixInput");
    if (fixInput) {
      fixInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && !ev.isComposing) {
          ev.preventDefault();
          sheet.querySelector("#umQuickFixBtn")?.click();
        }
      });
    }

    const sceneSearch = sheet.querySelector("#umSceneSearch");
    if (sceneSearch) {
      sceneSearch.addEventListener("input", (ev) => {
        sceneFilter = ev.target.value;
        const pos = ev.target.selectionStart;
        renderModal();
        const next = document.getElementById("umSceneSearch");
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      });
    }

    const previewInput = sheet.querySelector("#umPreviewQuery");
    if (previewInput) {
      previewInput.addEventListener("input", (ev) => {
        previewQuery = ev.target.value;
        const pos = ev.target.selectionStart;
        renderModal();
        const next = document.getElementById("umPreviewQuery");
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      });
    }

    sheet.querySelectorAll("[data-act]").forEach((el) => {
      el.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const act = el.dataset.act;
        const id = el.dataset.id || "";
        if (act === "close") return closeModal();
        if (!ch || !entry) return;

        try {
          if (act === "clear-preview-q") { previewQuery = ""; return renderModal(); }
          if (act === "copy-stable" || act === "copy-recall") {
            const s = entry.ledger.settings;
            const lastUser = previewQuery.trim() || (ch?.messages || []).slice().reverse().find((m) => m && m.role === "user")?.text || "";
            const { persona } = getActiveCtx();
            let txt = "";
            if (act === "copy-stable") {
              txt = NS.core.renderStableMemory(entry.ledger, { charName: c?.name || "", personaName: persona?.name || "" });
            } else {
              const extras = typeof NS.recall.collectRecallExtras === "function"
                ? NS.recall.collectRecallExtras(s, ch?.messages || [], lastUser)
                : null;
              if (extras) extras.orderOpts = { charName: c?.name || "", personaName: persona?.name || "" };
              txt = NS.core.renderRecalledMemory(NS.recall.fastRecall(entry.scenes || [], entry.ledger, ch?.messages || [], lastUser, s).map((x) => x.scene), extras);
            }
            if (!txt) return showNotice("복사할 내용이 없어요.");
            try {
              await navigator.clipboard.writeText(txt);
              showNotice("클립보드에 복사했어요.");
            } catch (_) {
              showNotice("복사에 실패했어요.", true);
            }
            return;
          }
          if (act === "retry-load") { await NS.db.ensureLoaded(ch.id, { force: true }); return renderModal(); }
          if (act === "toggle-tip") { showCacheTip = !showCacheTip; return renderModal(); }
          if (act === "toggle-recalled") { onlyRecalled = !onlyRecalled; return renderModal(); }
          if (act === "expand-threads") {
            const kinds = NS.core.THREAD_GROUP_ORDER || ["pending", "secret", "state", "promise", "emotion"];
            const activeKinds = kinds.filter((k) => (entry.ledger.threads || []).some((t) => (showResolved || t.status !== "resolved") && (kinds.includes(t.kind) ? t.kind : "pending") === k));
            const allCollapsed = activeKinds.length > 0 && activeKinds.every((k) => collapsedThreadKinds.has(k));
            if (allCollapsed) collapsedThreadKinds.clear();
            else activeKinds.forEach((k) => collapsedThreadKinds.add(k));
            return renderModal();
          }
          if (act === "toggle-thread-kind") {
            const k = el.dataset.kind || "";
            if (k) {
              if (collapsedThreadKinds.has(k)) collapsedThreadKinds.delete(k);
              else collapsedThreadKinds.add(k);
            }
            return renderModal();
          }
          if (act === "expand-facts") { expandFacts = !expandFacts; return renderModal(); }
          if (act === "expand-scenes") { expandScenes = !expandScenes; return renderModal(); }
          if (act === "toggle-master") {
            const nextEnabled = !(entry.ledger.settings.enabled !== false);
            const nextSettings = NS.config.normalizeSettings({ ...entry.ledger.settings, enabled: nextEnabled });
            await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: nextSettings });
            showNotice(nextEnabled ? "우주서재를 켰어요." : "우주서재를 껐어요.");
            return renderModal();
          }
          if (act === "inline-add-thread") { editingItem = { type: "thread", id: "__new__" }; return renderModal(); }
          if (act === "inline-add-relation") { editingItem = { type: "relation", id: "__new__" }; return renderModal(); }
          if (act === "inline-add-fact") { editingItem = { type: "fact", id: "__new__" }; return renderModal(); }
          if (act === "inline-add-scene") { editingItem = { type: "scene", id: "__new__" }; return renderModal(); }
          if (act === "clear-expired-trackers") {
            const liveBase = NS.core.extractLatestDate ? NS.core.extractLatestDate(ch?.messages || [], entry.scenes || []) : "";
            const prev = Array.isArray(entry.ledger.settings?.trackers) ? entry.ledger.settings.trackers : [];
            const next = prev.filter((t) => !(NS.core.isTrackerExpired && NS.core.isTrackerExpired(t, liveBase)));
            const removed = prev.length - next.length;
            if (!removed) return showNotice("기한 지난 트래커가 없어요.");
            return confirmAction(`기한 지난 트래커 ${removed}개를 한 번에 삭제할까요?`, async () => {
              await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: { ...entry.ledger.settings, trackers: next } });
              showNotice(`기한 지난 트래커 ${removed}개를 정리했어요.`);
              renderModal();
            }, true);
          }
          if (act === "toggle-resolved") { showResolved = !showResolved; return renderModal(); }
          if (act === "manage-back") { manageSection = "menu"; pendingImport = null; return renderModal(); }
          if (act === "dismiss-conflict") {
            const key = el.dataset.key || "";
            if (!key) return;
            const prev = Array.isArray(entry.ledger.settings.dismissedConflicts) ? entry.ledger.settings.dismissedConflicts : [];
            const nextSettings = NS.config.normalizeSettings({
              ...entry.ledger.settings,
              dismissedConflicts: [...new Set([...prev, key])]
            });
            await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: nextSettings });
            return renderModal();
          }
          if (act === "build-chapters") {
            foldBusy = true;
            renderModal();
            try {
              const res = await NS.chapters.buildChapters({ chara: c, chatId: ch.id });
              if (res.added > 0) showNotice(`챕터 ${res.added}개를 만들었어요.`);
              else showNotice(`아직 묶을 오래된 장면이 부족해요 (현재 ${res.count || 0}개).`);
            } finally {
              foldBusy = false;
              renderModal();
            }
            return;
          }
          if (act === "open-note-popup") {
            notePopupKind = el.dataset.kind || "";
            notePopupEditId = "";
            return renderModal();
          }
          if (act === "edit-extra") {
            notePopupKind = el.dataset.kind || "";
            notePopupEditId = el.dataset.id || "";
            return renderModal();
          }
          if (act === "close-note-popup") {
            notePopupKind = "";
            notePopupEditId = "";
            return renderModal();
          }
          if (act === "add-extra") {
            const kind = el.dataset.kind || "";
            const prevList = Array.isArray(entry.ledger.settings[kind]) ? [...entry.ledger.settings[kind]] : [];
            const prevItem = notePopupEditId ? prevList.find((x) => String(x?.id) === String(notePopupEditId)) : null;
            const targetId = prevItem ? prevItem.id : "";
            let item = null;
            if (kind === "chapters") {
              const title = document.getElementById("umExChTitle")?.value.trim() || "";
              const time_label = document.getElementById("umExChTime")?.value.trim() || "";
              const summary = document.getElementById("umExChSummary")?.value.trim() || "";
              if (!title) return showNotice("챕터 제목을 입력해 주세요.", true);
              item = { ...(prevItem || {}), id: targetId || NS.core.genId("ch"), title, time_label, summary, scene_ids: prevItem?.scene_ids || [] };
            } else if (kind === "trackers") {
              const label = document.getElementById("umExTkLabel")?.value.trim() || "";
              const value = document.getElementById("umExTkVal")?.value.trim() || "";
              if (!label || !value) return showNotice("이름과 값을 입력해 주세요.", true);
              const baseDate = NS.core.extractLatestDate
                ? NS.core.extractLatestDate(ch?.messages || [], entry.scenes || [])
                : "";
              const rawDate = document.getElementById("umExTkDate")?.value.trim() || "";
              const endDate = document.getElementById("umExTkEndDate")?.value.trim() || "";
              const stateRaw = document.getElementById("umExTkState")?.value || "auto";
              const state = ["auto", "expired", "active"].includes(stateRaw) ? stateRaw : "auto";
              const date = NS.core.formatTrackerDateLabel
                ? NS.core.formatTrackerDateLabel({ value, date: rawDate, endDate }, baseDate)
                : (rawDate || ((baseDate && NS.core.computeTrackerDate) ? NS.core.computeTrackerDate(value, baseDate) : ""));
              item = { ...(prevItem || {}), id: targetId || NS.core.genId("tk"), label, value, date, endDate, state, kind: prevItem?.kind || "note" };
            } else if (kind === "places") {
              const name = document.getElementById("umExPlName")?.value.trim() || "";
              const detail = document.getElementById("umExPlDetail")?.value.trim() || "";
              if (!name || !detail) return showNotice("장소명과 특징을 입력해 주세요.", true);
              item = { id: targetId || NS.core.genId("pl"), name, detail };
            } else if (kind === "keepsakes") {
              const name = document.getElementById("umExKsName")?.value.trim() || "";
              const owner = document.getElementById("umExKsOwner")?.value.trim() || "";
              const detail = document.getElementById("umExKsDetail")?.value.trim() || "";
              if (!name && !detail) return showNotice("물건명이나 의미를 입력해 주세요.", true);
              item = { id: targetId || NS.core.genId("ks"), name: name || detail.slice(0, 20), owner, detail };
            } else if (kind === "notebook") {
              const who = document.getElementById("umExNbWho")?.value.trim() || "";
              const text = document.getElementById("umExNbText")?.value.trim() || "";
              if (!who || !text) return showNotice("인물명과 메모 내용을 입력해 주세요.", true);
              item = { id: targetId || NS.core.genId("nb"), who, text };
            }
            if (!item) return;
            const nextList = prevItem
              ? prevList.map((x) => (String(x?.id) === String(prevItem.id) ? item : x))
              : [...prevList, item];
            const nextSettings = NS.config.normalizeSettings({ ...entry.ledger.settings, [kind]: nextList });
            await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: nextSettings });
            notePopupKind = "";
            notePopupEditId = "";
            showNotice("추가했어요.");
            return renderModal();
          }
          if (act === "del-extra") {
            const kind = el.dataset.kind || "";
            const prevList = Array.isArray(entry.ledger.settings[kind]) ? entry.ledger.settings[kind] : [];
            const nextSettings = NS.config.normalizeSettings({
              ...entry.ledger.settings,
              [kind]: prevList.filter((x) => String(x.id) !== String(id))
            });
            await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: nextSettings });
            showNotice("삭제했어요.");
            return renderModal();
          }
          if (act === "del-person") {
            const pName = el.dataset.name || "";
            if (!pName) return;
            const relatedFacts = (entry.ledger.facts || []).filter((f) => String(f.who || "").trim() === pName);
            const msg = `"${pName}" 인물을 목록에서 완전히 삭제할까요?\n연결된 인물 정보 ${relatedFacts.length}건이 함께 삭제되며 되돌릴 수 없어요.`;
            return confirmAction(msg, async () => {
              const nextFacts = (entry.ledger.facts || []).filter((f) => String(f.who || "").trim() !== pName);
              await NS.db.saveLedger(ch.id, { ...entry.ledger, facts: nextFacts });
              if (focusPerson === pName) focusPerson = "__all__";
              showNotice(`"${pName}" 인물과 관련 정보 ${relatedFacts.length}건을 삭제했어요.`);
              renderModal();
            }, true);
          }
          if (act === "cancel-edit") { editingItem = null; return renderModal(); }

          // 편집 열기
          if (act === "edit-thread") { editingItem = { type: "thread", id }; return renderModal(); }
          if (act === "edit-relation") { editingItem = { type: "relation", id }; return renderModal(); }
          if (act === "edit-fact") { editingItem = { type: "fact", id }; return renderModal(); }
          if (act === "edit-scene") { editingItem = { type: "scene", id }; return renderModal(); }

          // 진행 중인 일 체크/해제
          if (act === "toggle-thread") {
            const next = entry.ledger.threads.map((x) =>
              x.id === id ? { ...x, status: x.status === "resolved" ? "open" : "resolved", updatedAt: Date.now() } : x
            );
            await NS.db.saveLedger(ch.id, { ...entry.ledger, threads: next });
            return renderModal();
          }

          // Thread 저장/삭제
          if (act === "save-thread") {
            const title = document.getElementById("umEdThreadTitle")?.value.trim() || "";
            const detail = document.getElementById("umEdThreadDetail")?.value.trim() || "";
            const deadline = document.getElementById("umEdThreadDeadline")?.value.trim() || "";
            const aware = document.getElementById("umEdThreadAware")?.value.trim() || "";
            const unaware = document.getElementById("umEdThreadUnaware")?.value.trim() || "";
            if (!title && !detail) return showNotice("내용을 입력해 주세요.", true);
            const item = NS.core.normalizeThread({
              id: id || NS.core.genId("th"),
              kind: document.getElementById("umEdThreadKind")?.value || "pending",
              status: document.getElementById("umEdThreadStatus")?.value || "open",
              title,
              detail,
              deadline,
              aware,
              unaware
            });
            const next = [...entry.ledger.threads];
            const idx = next.findIndex((x) => x.id === item.id);
            if (idx >= 0) next[idx] = item; else next.unshift(item);
            await NS.db.saveLedger(ch.id, { ...entry.ledger, threads: next });
            editingItem = null;
            mainView = "memory";
            showNotice("저장했어요.");
            return renderModal();
          }
          if (act === "del-thread") {
            return confirmAction("이 항목을 삭제할까요?", async () => {
              const next = entry.ledger.threads.filter((x) => x.id !== id);
              await NS.db.saveLedger(ch.id, { ...entry.ledger, threads: next });
              editingItem = null;
              renderModal();
            }, true);
          }

          // Relation 저장/삭제
          if (act === "save-relation") {
            const a = document.getElementById("umEdRelA")?.value.trim() || "";
            const b = document.getElementById("umEdRelB")?.value.trim() || "";
            const dir = document.getElementById("umEdRelDir")?.value === "one" ? "one" : "two";
            const label = document.getElementById("umEdRelLabel")?.value.trim() || "";
            if (!a || !b || !label) return showNotice("인물 A, 인물 B, 관계 설명을 모두 입력해 주세요.", true);
            const item = NS.core.normalizeRelation({ id: id || NS.core.genId("rl"), a, b, dir, label });
            const prev = Array.isArray(entry.ledger.settings?.relations) ? [...entry.ledger.settings.relations] : [];
            const idx = prev.findIndex((x) => x.id === item.id);
            if (idx >= 0) prev[idx] = item; else prev.push(item);
            await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: { ...(entry.ledger.settings || {}), relations: prev } });
            editingItem = null;
            showNotice("관계를 저장했어요.");
            return renderModal();
          }
          if (act === "del-relation") {
            return confirmAction("이 관계를 삭제할까요?", async () => {
              const prev = Array.isArray(entry.ledger.settings?.relations) ? entry.ledger.settings.relations : [];
              const next = prev.filter((x) => x.id !== id);
              await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: { ...(entry.ledger.settings || {}), relations: next } });
              editingItem = null;
              renderModal();
            }, true);
          }

          // Fact 저장/삭제
          if (act === "save-fact") {
            const text = document.getElementById("umEdFactText")?.value.trim() || "";
            if (!text) return showNotice("인물 정보를 입력해 주세요.", true);
            const item = NS.core.normalizeFact({
              id: id || NS.core.genId("ft"),
              who: document.getElementById("umEdFactWho")?.value.trim() || "",
              text
            });
            const next = [...entry.ledger.facts];
            const idx = next.findIndex((x) => x.id === item.id);
            if (idx >= 0) next[idx] = item; else next.push(item);
            await NS.db.saveLedger(ch.id, { ...entry.ledger, facts: next });
            editingItem = null;
            mainView = "memory";
            showNotice("저장했어요.");
            return renderModal();
          }
          if (act === "del-fact") {
            return confirmAction("이 인물 정보를 삭제할까요?", async () => {
              const next = entry.ledger.facts.filter((x) => x.id !== id);
              await NS.db.saveLedger(ch.id, { ...entry.ledger, facts: next });
              editingItem = null;
              renderModal();
            }, true);
          }

          // Scene 저장/삭제
          if (act === "save-scene") {
            const title = document.getElementById("umEdSceneTitle")?.value.trim() || "";
            const summary = document.getElementById("umEdSceneSummary")?.value.trim() || "";
            if (!title && !summary) return showNotice("장면 제목이나 요약을 입력해 주세요.", true);
            const prev = id ? entry.scenes.find((x) => x.scene_id === id) : null;
            const events = String(document.getElementById("umEdSceneEvents")?.value || "")
              .split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
            const quotes = String(document.getElementById("umEdSceneQuotes")?.value || "")
              .split(/\r?\n/).map((line) => {
                const trimmed = line.trim();
                if (!trimmed) return null;
                const parts = trimmed.split("|");
                if (parts.length >= 3) return { by: parts[0].trim(), to: parts[1].trim(), text: parts.slice(2).join("|").trim() };
                if (parts.length === 2) return { by: parts[0].trim(), to: "", text: parts[1].trim() };
                return { by: "", to: "", text: trimmed };
              }).filter((q) => q && q.text);
            const recollections = String(document.getElementById("umEdSceneRecols")?.value || "")
              .split(/\r?\n/).map((line) => {
                const trimmed = line.trim();
                if (!trimmed) return null;
                const parts = trimmed.split("|");
                const who = (parts[0] || "").trim();
                const rem = ["full", "partial", "none"].includes((parts[1] || "").trim()) ? parts[1].trim() : "full";
                const txt = parts.slice(2).join("|").trim();
                return who ? { who, remembers: rem, text: rem === "partial" ? "" : txt, kept: rem === "partial" ? txt : "" } : null;
              }).filter(Boolean);
            const keywords = String(document.getElementById("umEdSceneKeywords")?.value || "")
              .split(/[,，]+/).map((v) => v.trim()).filter(Boolean);
            const sc = NS.core.normalizeScene({
              scene_id: id || NS.core.genId("sc"),
              title: title || "제목 없는 장면",
              time_label: document.getElementById("umEdSceneTime")?.value.trim() || "",
              place: document.getElementById("umEdScenePlace")?.value.trim() || "",
              summary,
              events,
              quotes,
              recollections,
              keywords,
              start_index: prev?.start_index ?? null,
              end_index: prev?.end_index ?? null,
              source: prev?.source || "manual"
            });
            await NS.db.upsertScenes(ch.id, [sc]);
            if (["embed", "hybrid"].includes(entry.ledger.settings.recallMode) && NS.vectors?.embedAndSaveScenes) {
              NS.vectors.embedAndSaveScenes({ chatId: ch.id, scenes: [sc], settings: entry.ledger.settings, chara: c }).catch(() => {});
            }
            editingItem = null;
            mainView = "memory";
            showNotice("저장했어요.");
            return renderModal();
          }
          if (act === "del-scene") {
            return confirmAction("이 지난 이야기를 삭제할까요?", async () => {
              await NS.db.deleteScene(ch.id, id);
              editingItem = null;
              renderModal();
            }, true);
          }

          // 하단 빠른 수정 바 ("틀렸거나 빠진 게 있으면 알려 주세요")
          if (act === "quick-fix") {
            const val = document.getElementById("umQuickFixInput")?.value.trim() || "";
            if (!val) return;
            correctBusy = true;
            renderModal();
            try {
              const res = await NS.correct.applyCorrection({
                instruction: val,
                chara: c,
                chatId: ch.id,
                focusPerson
              });
              showNotice(res.message);
            } finally {
              correctBusy = false;
              renderModal();
            }
            return;
          }

          // 기존 요약 가져오기
          if (act === "fill-existing-summary") {
            const sumEntry = ch?.id && c?.summaryByChat?.[ch.id];
            const text = String(sumEntry?.body ?? c?.summary ?? c?.summaryConfig?.body ?? "");
            const ta = document.getElementById("umImportText");
            if (ta) ta.value = text;
            return;
          }
          if (act === "import-recover") {
            pendingImport = NS.importer.recoverLastImport();
            statusMessage = "";
            showNotice("직전 응답을 추가 과금 없이 복구했어요!");
            return renderModal();
          }
          if (act === "import-analyze") {
            const text = document.getElementById("umImportText")?.value || "";
            importBusy = true;
            statusMessage = "AI가 요약 내용을 분류 중이에요…";
            renderModal();
            try {
              pendingImport = await NS.importer.analyzeSummaryText({
                text,
                chara: c,
                settings: entry.ledger.settings,
                onStatus: (m) => { statusMessage = m; renderModal(); }
              });
              statusMessage = "";
            } finally {
              importBusy = false;
              renderModal();
            }
            return;
          }
          if (act === "import-cancel") { pendingImport = null; return renderModal(); }
          if (act === "import-commit") {
            if (!pendingImport) return;
            const markCurrentFolded = Boolean(document.getElementById("umMarkFolded")?.checked);
            importBusy = true;
            renderModal();
            try {
              const res = await NS.importer.commitImportedData(ch.id, pendingImport, { markCurrentFolded });
              if (res.addedScenes > 0 && ["embed", "hybrid"].includes(entry.ledger.settings.recallMode) && NS.vectors?.embedAndSaveScenes) {
                NS.vectors.embedAndSaveScenes({ chatId: ch.id, scenes: pendingImport.scenes || [], settings: entry.ledger.settings, chara: c }).catch(() => {});
              }
              pendingImport = null;
              mainView = "memory";
              manageSection = "menu";
              showNotice(`저장 완료! 장면 ${res.addedScenes} · 진행 ${res.addedThreads} · 정보 ${res.addedFacts}`);
            } finally {
              importBusy = false;
              renderModal();
            }
            return;
          }

          // 설정 & 수동 정리
          if (act === "save-settings") {
            const nextSettings = NS.config.normalizeSettings({
              ...entry.ledger.settings,
              enabled: entry.ledger.settings.enabled !== false,
              windowTurns: Number(document.getElementById("umCfgWindow")?.value),
              foldThresholdTurns: Number(document.getElementById("umCfgThreshold")?.value),
              maxRecallScenes: Number(document.getElementById("umCfgMaxRecall")?.value),
              recallMode: ["fast", "embed", "hybrid", "model"].includes(document.getElementById("umCfgRecallMode")?.value)
                ? document.getElementById("umCfgRecallMode").value
                : "fast",
              embedConnectionId: document.getElementById("umCfgEmbedConn")?.value || "",
              embedModel: document.getElementById("umCfgEmbedModel")?.value.trim() || "",
              modelId: document.getElementById("umCfgModel")?.value || ""
            });
            await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: nextSettings });
            if (["embed", "hybrid"].includes(nextSettings.recallMode) && NS.vectors?.ensureLoaded) {
              NS.vectors.ensureLoaded(ch.id, { force: true }).then(() => renderModal());
            }
            showNotice("설정을 저장했어요.");
            return renderModal();
          }
          if (act === "stop-vectors") {
            NS.vectors?.requestStop?.(ch.id);
            statusMessage = "현재 배치가 끝나면 색인을 중지할게요…";
            return renderModal();
          }
          if (act === "index-vectors") {
            const nextSettings = NS.config.normalizeSettings({
              ...entry.ledger.settings,
              embedConnectionId: document.getElementById("umCfgEmbedConn")?.value || entry.ledger.settings.embedConnectionId || "",
              embedModel: document.getElementById("umCfgEmbedModel")?.value.trim() ?? entry.ledger.settings.embedModel ?? ""
            });
            await NS.db.saveLedger(ch.id, { ...entry.ledger, settings: nextSettings });
            embedBusy = true;
            statusMessage = "장면 임베딩 색인 시작…";
            renderModal();
            try {
              const res = await NS.vectors.embedAndSaveScenes({
                chatId: ch.id,
                scenes: entry.scenes || [],
                settings: nextSettings,
                chara: c,
                onStatus: (m) => { statusMessage = m; renderModal(); }
              });
              statusMessage = res.embedded > 0
                ? `임베딩 색인 완료: 새로 ${res.embedded}개 · 기존 유지 ${res.skipped}개${res.stopped ? " (중지됨)" : ""}`
                : `이미 모든 장면(${res.skipped}개)이 색인돼 있어요.`;
              showNotice(statusMessage);
            } finally {
              embedBusy = false;
              renderModal();
            }
            return;
          }
          if (act === "clear-room-memory") {
            confirmAction(
              "이 대화방의 우주서재 기억(장면·진행 중인 일·인물 정보·수첩·트래커·챕터)을 모두 비울까요?\n(모델·창 크기 등 설정과 본 채팅·요약은 그대로 유지돼요.)",
              async () => {
                try {
                  await NS.db.clearRoomMemory(ch.id);
                  pendingImport = null;
                  editingItem = null;
                  statusMessage = "";
                  showNotice("이 방 우주서재를 모두 비웠어요.");
                  renderModal();
                } catch (err) {
                  showNotice(err?.message || "전체 비우기에 실패했어요.", true);
                }
              },
              true
            );
            return;
          }
          if (act === "stop-fold") {
            NS.fold.requestStopFold?.(ch.id);
            statusMessage = "현재 배치가 끝나는 대로 중지할게요…";
            return renderModal();
          }
          if (act === "manual-fold" || act === "manual-fold-recent") {
            const rawRecent = document.getElementById("umFoldRecentTurns")?.value?.trim() || "";
            if (rawRecent) recentFoldTurnsInput = rawRecent;
            const recentTurns = act === "manual-fold-recent" ? Math.max(1, Number(rawRecent) || 0) : null;
            if (act === "manual-fold-recent" && !recentTurns) {
              return showNotice("정리할 최근 턴 수를 입력해 주세요.", true);
            }
            foldBusy = true;
            statusMessage = recentTurns
              ? `최근 ${recentTurns}턴 구간 연속 정리 시작…`
              : "밀린 대화 연속 정리 시작…";
            renderModal();
            try {
              const res = await NS.fold.runFoldAll(c, ch, {
                recentTurns,
                onStatus: (m) => { statusMessage = m; renderModal(); }
              });
              if (res.ran) {
                const tail = res.stopped ? " (중지됨 · 저장 완료)" : "";
                statusMessage = `완료: ${res.batches}배치 · 장면 +${res.scenesAdded} · 대화 ${res.foldedCount}개${tail}`;
                showNotice(statusMessage);
              } else if (res.reason === "within_window") {
                statusMessage = `아직 창 크기(${entry.ledger.settings.windowTurns}턴) 안쪽 대화만 있어요.`;
                showNotice(statusMessage);
              } else if (res.reason === "nothing_pending") {
                statusMessage = "정리할 밀린 대화가 없어요.";
                showNotice(statusMessage);
              } else {
                statusMessage = "";
              }
            } catch (err) {
              statusMessage = `중지됨: ${err?.message || "네트워크 오류"} (완료 구간까지 저장됨 — 다시 누르면 이어서 진행돼요)`;
              showNotice(err?.message || "작업 중 오류가 발생했어요.", true);
            } finally {
              foldBusy = false;
              renderModal();
            }
            return;
          }
        } catch (err) {
          showNotice(err?.message || "작업 중 오류가 발생했어요.", true);
        }
      });
    });
  }

  function ensureOverlay() {
    let overlay = document.getElementById(OVERLAY_ID);
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.innerHTML = `<div id="ujoo-mem-sheet" role="dialog" aria-modal="true" aria-label="우주서재"></div>`;
    overlay.addEventListener("click", (e) => { if (e.target === overlay) closeModal(); });
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKeyDown);
    return overlay;
  }

  function onKeyDown(e) {
    if (e.key === "Escape" && document.getElementById(OVERLAY_ID)?.classList.contains("show")) {
      if (notePopupKind) {
        notePopupKind = "";
        renderModal();
        return;
      }
      closeModal();
    }
  }

  async function openModal() {
    injectStyles();
    const overlay = ensureOverlay();
    overlay.classList.add("show");
    statusMessage = "";
    renderModal();
    const { ch } = getActiveCtx();
    if (ch?.id) {
      await NS.db.ensureLoaded(ch.id);
      if (NS.vectors?.ensureLoaded) NS.vectors.ensureLoaded(ch.id).then(() => { if (overlay.classList.contains("show")) renderModal(); });
      if (overlay.classList.contains("show")) renderModal();
    }
  }

  function closeModal() {
    document.getElementById(OVERLAY_ID)?.classList.remove("show");
    editingItem = null;
  }

  function tick() {
    injectStyles();
    ensureHeaderButton();
    const { ch } = getActiveCtx();
    const cid = ch?.id || null;
    if (cid !== lastChatId) {
      lastChatId = cid;
      focusPerson = "__all__";
      onlyRecalled = false;
      if (cid) NS.db.ensureLoaded(cid);
    }
    rafId = requestAnimationFrame(tick);
  }

  function mount() {
    injectStyles();
    registerHeaderSlot();
    ensureHeaderButton();
    if (rafId == null) rafId = requestAnimationFrame(tick);
  }

  function unmount() {
    if (rafId != null) { cancelAnimationFrame(rafId); rafId = null; }
    unregisterHeaderSlot();
    document.removeEventListener("keydown", onKeyDown);
    document.getElementById(BTN_ID)?.remove();
    document.getElementById(OVERLAY_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
  }

  NS.ui = { mount, unmount, openModal, closeModal };
})();
