# 우주서재 (`ujoo_memory`)

우주챗(Cloudflare Pages + Supabase)을 위한 **캐시 친화적 장기기억 확장**입니다.

## 폴더 구조
```text
ujoo_memory/
  index.js              # 확장 진입점 (모듈 로더 · 훅 등록 · 정리)
  src/
    config.js           # 상수, 기본 설정, 모델 연결 선택
    core.js             # 데이터 정규화, JSON 파싱, 고정/회상 프롬프트 렌더러
    db.js               # Supabase user_memory_ledger / user_memory_scenes CRUD + DB 전체 메시지 조회
    recall.js           # fastRecall (한국어 2글자 조각 + IDF 가중치 + 미해결 장부 연동)
    fold.js             # 창 밖 대화 백그라운드 장면 접기 + 장부 갱신
    import-summary.js   # 기존 요약/타임라인 → 장면 카드 & 미해결 장부 AI 자동 분류
    correct.js          # 하단 빠른 수정 바 ("틀렸거나 빠진 게 있으면 알려 주세요")
    ui.js               # 유니챗 스타일 다크 시트 UI (인물 필터 · 체크박스 · 회상 필터 · 직접 수정)
```

## 설치 및 연결 방법
1. **Supabase SQL 실행**: 우주챗의 최신 `schema.sql`을 SQL Editor에서 실행해 `user_memory_ledger`, `user_memory_scenes` 테이블과 RLS 정책을 생성합니다.
2. **GitHub 업로드**: 이 폴더 안의 파일들(`index.js`, `src/...`)을 새 GitHub 저장소(예: `아이디/ujoo_memory`) 루트에 올립니다. (Public 저장소 기준)
3. **우주챗에서 확장 등록**: 우주챗 → `확장` → 저장소 주소(`아이디/ujoo_memory`) 추가 후 토글을 켭니다.
4. **채팅방 상단 우측(카톡창 아이콘 왼쪽)의 책 아이콘(`📖`)**으로 우주서재를 엽니다.

## 프롬프트 캐싱 보존 방식
* **고정 기억 (`user_memory_ledger`)**: 미해결 장부 + 핵심 사실 → `history` **앞**에 주입 (장면이 새로 접힐 때만 갱신되어 캐시가 잘 유지됩니다.)
* **동적 회상 (`user_memory_scenes`)**: 이번 턴과 키워드가 맞는 과거 장면 → `history` **뒤 / 현재 사용자 메시지 직전**에 주입 (매 턴 바뀌어도 앞쪽 2~3만 토큰 대화 기록 캐시가 깨지지 않습니다.)

## 기존 진행 중인 방에서 시작하기
1. `📚 우주서재` → **`설정`** 탭에서 저렴한 모델(예: `gemini 3 flash`)을 선택하고 저장합니다.
2. **`가져오기`** 탭에서 기존 요약을 불러오거나 붙여넣은 뒤 **`AI로 분류하기`**를 누릅니다.
3. 분류 결과(장면 카드 / 미해결 장부 / 핵심 사실)를 확인하고 **`우주서재에 저장하기`**를 누릅니다.
