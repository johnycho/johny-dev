# johny-dev 에이전트 규칙

> 이 파일의 실제 위치는 `.ai-agent-common/RULES.md` 이고, 저장소 최상위의 `CLAUDE.md`, `AGENTS.md` 는 이 파일로 가는 링크다. 본문에 적힌 경로는 **저장소 최상위 기준**이다(링크 대상만 이 파일 위치 기준).

johny-dev 기술 블로그 (Docusaurus). 게시글은 `blog/*.mdx`로 작성하며(`YYYY-MM-DD-slug.mdx`), 주제별 문서는 `wiki/`(URL `/wiki/*`), UI 커스터마이징은 `src/`에 있다.

## 규칙은 `.ai-agent-common/` 에서 관리한다
작업 규칙은 **wiki(참조) · skill(절차) · hook(자동 검증)** 으로 분리되어 [`.ai-agent-common/`](README.md) 에 중앙 관리된다. Claude Code, Codex 가 같은 원본을 읽고, 에이전트 폴더(`.claude/`, `.codex/`, `.agents/`)에는 등록 설정과 이 폴더로 가는 링크만 둔다. 색인: [`.ai-agent-common/README.md`](README.md)

- **게시글(.mdx) 작성 규칙** → [`.ai-agent-common/wiki/blog-authoring.md`](wiki/blog-authoring.md)
  - 절차/스킬 → [`.ai-agent-common/skills/blog-post/SKILL.md`](skills/blog-post/SKILL.md) (또는 `/blog-post`)
  - 핵심: 프론트매터(`authors: [ johnycho ]`, tags는 `blog/tags.yml` 등록분) → `<!-- truncate -->` → 본문 H1 중복 금지 → MDX(v3) 위험문자 주의
- **스프링 부트 업데이트 시리즈(3.2.0 이후)** → [`.ai-agent-common/wiki/spring-boot-updates.md`](wiki/spring-boot-updates.md)
  - 절차/스킬 → [`.ai-agent-common/skills/trend-post-spring/SKILL.md`](skills/trend-post-spring/SKILL.md) (또는 `/trend-post-spring`)
  - 핵심: 공식 소스(release-calendar·spring.io/blog·GitHub releases)로 사실 검증 → **주제별**로 작성 → 형식은 blog-authoring 규칙 준수
- **커밋 전 규칙 동기화(필수)** → [`.ai-agent-common/skills/rule-sync/SKILL.md`](skills/rule-sync/SKILL.md) (또는 `/rule-sync`)
  - 커밋 요청을 받으면 커밋 전에, 마지막 커밋 이후 받은 피드백(지양어, 표현, 그림, 구조)이 규칙 파일에 반영됐는지 확인하고 빠진 것을 추가한 뒤 블로그 전체에 적용한다.
  - hook이 강제: 사용자 메시지는 피드백 원장에 자동 기록되고, 모든 메시지에 처리 결과(`feedback.py resolve`)가 붙고 사용자가 승인해야 커밋된다. 승인은 Claude가 대응표를 보여 준 뒤 `bash .ai-agent-common/skills/rule-sync/approve.sh`를 단독으로 실행하면 hook이 권한 확인 창을 띄우고, 사용자가 허용할 때만 실행된다(사용자가 `! bash .ai-agent-common/skills/rule-sync/approve.sh`로 직접 실행해도 된다). 블로그 전체 폴리싱 스캔 지적이 남아 있거나, 승인 뒤 파일이 바뀌어도 막힌다(git pre-commit도 같은 검사). Claude는 확인 창을 거치지 않고 승인하거나 원장, 도장 파일을 건드리지 않는다.
  - **막히면 임의로 바꾸지 않는다.** 글 수정안, 예외 등록안(사유), 규칙 갱신안을 사용자에게 보여 주고 확인을 받은 뒤 반영하고, 커밋을 다시 시도한다.
  - 핵심: 피드백 수집 → 반영 위치 분류 → 스캔으로 활용형까지 잡히는지 시험 → 규칙 추가 → 오탐 점검 → 전체 스윕 → 빌드 → 보고 후 커밋
- **Git 계정 정책** → [`.ai-agent-common/wiki/git-account.md`](wiki/git-account.md)
  - 이 저장소는 **johnycho** 계정으로 커밋·푸시 (머신 기본은 johny-cho). 커밋/푸시 시 hook이 자동 검증.
  - 커밋 identity는 repo-local git config에 johnycho / johnycho.dev@gmail.com로 고정됨.
- **유틸 서버리스(Vercel) — `tools/johny-utils`** → [`.ai-agent-common/wiki/vercel-deploy.md`](wiki/vercel-deploy.md)
  - Cusdis→Slack 중계(`/api/webhook`·`/api/slack-action`) + 게시글 조회수(`/api/view-count`, Upstash Redis). 프런트: `src/viewCount.ts`·`src/components/ViewCount.tsx`.
  - 배포 절차/스킬 → [`.ai-agent-common/skills/deploy-utils/SKILL.md`](skills/deploy-utils/SKILL.md) (또는 `/deploy-utils`). 배포는 **사용자 승인 후** 프로덕션 별칭 `https://johny-utils.vercel.app` 로만.
- **소개 페이지(/about)·이력서 PDF 수정** → [`.ai-agent-common/wiki/about-resume.md`](wiki/about-resume.md)
  - 절차/스킬 → [`.ai-agent-common/skills/resume-verify/SKILL.md`](skills/resume-verify/SKILL.md) (또는 `/resume-verify`)
  - 핵심: 내용은 **단일 원천 `src/components/resume/data.ts`** 만 수정 → **Rezumi 피드백 반영** → **PDF 페이지 오버플로 최종 확인**(헤드리스 렌더로 항목이 다음 페이지로 어색하게 넘어가지 않는지)까지 하고 종료.

## 에이전트별 차이 (Claude Code · Codex)
이 파일(`AGENTS.md`는 이 파일로 가는 링크)과 skill 본문은 Claude Code 표기로 쓴다. Codex 에서는 아래 표대로 바꿔 읽는다. 규칙, 절차, 훅이 막는 대상은 같다.

| 항목 | Claude Code | Codex |
|---|---|---|
| skill 호출 | `/blog-post` (`.claude/skills/<이름>` 은 `.ai-agent-common/skills/<이름>` 링크) | `$blog-post` (`.agents/skills/<이름>` 도 같은 원본으로 가는 링크). 본문의 `/<이름>` 은 `$<이름>` 으로 읽는다 |
| 사용자 확인 | `AskUserQuestion` 선택지 창 | 번호 선택지를 텍스트로 제시하고 번호로 답받는다(`1. <안> (Recommended)` `2. <안>` …). 근거와 초안은 질문 전에 본문으로 보여 준다 |
| 명령 실행 확인 창(rule-sync 승인) | 검사 `guard-approval.sh` 가 확인 필요(exit 3)를 내면 어댑터 `.claude/hooks/policy.py` 가 훅의 `ask` 로 바꾼다. 또는 mod `blog-progress` 의 입력창 위 승인 카드 [승인](사용자가 누름)으로 승인한다 — 승인을 요청할 때는 대응표를 보여 준 뒤 `bash .claude/skills/blog-progress/bin/request-approval.sh --wait`(셸 제한 시간 600000ms)로 턴을 끝내지 않고 기다린다 — [승인]으로 도장이 찍히면 종료코드 0, 9분 안에 안 되면 3(같은 명령으로 다시 기다림). 기다리는 동안 Orca 상태는 작업 중이고 사용자가 따로 알리지 않아도 된다 | `.codex/rules/johny-dev.rules` 의 `prompt`. 저장소 최상위에서 `bash .ai-agent-common/skills/rule-sync/approve.sh` 를 단독으로 실행해야 확인 창이 뜨고, 다른 형태는 훅이 막는다 |
| 승인 요청 카드(사용자가 화면에서 누름) | `bash ~/.claude/skills/blog-progress/bin/request-approval.sh --title "<무엇을>" [--detail "<내용>"] --wait` → johny-dev 범위 Claude 세션 입력창 위 🙋 카드 [승인]·[거절] + 운영체제 알림 → 누르면 요청한 세션에 결과 메시지가 온다. 인자 없이 실행하면 rule-sync 승인 도장 대기로 등록 `--wait` 를 붙여 턴을 끝내지 않고 결정을 기다린다(그동안 Orca 상태 작업 중, 셸 제한 시간 600000ms): 승인 종료코드 0·거절 1, 9분 안에 결정이 없으면 3 → `--wait-id <요청ID>` 로 이어서 기다린다. 기다리는 동안 Orca 작업 공간은 안 읽음 + 메모 "🙋 승인 대기" 승인은 이 레포 작업을 하는 세션이 직접 요청한다. 다른 레포 세션이 대신 `--wait` 로 요청하면 이 레포 세션 하나가 함께 기다린다(그 탭도 Orca 작업 중) 범위 안 세션이 요청할 때는 `--wait` 대신 `--title …` 로 등록하고 출력된 요청 ID 로 `--confirm <ID>` 를 실행해 자기 탭에 Claude Code 확인 창을 띄운다(Orca 확인 대기, 허용 = 승인·거부 = 거절, mod 가 기록·전달). 등록만 하고 턴을 끝내도 mod 가 그 세션에 `--confirm` 을 지시한다. 카드가 뜨면 항상 범위 안 탭 하나에 확인 창이 뜬다. 확인 창은 사용자 설정 훅(mod `bin/confirm-hook.py`)이 띄우고, 훅이 확인 창을 띄운 경우에만 mod 가 결과를 기록한다(훅이 없으면 승인되지 않음). 훅 등록은 사용자가 PC 마다 한 번 직접 실행한다: `! bash ~/.claude/skills/<mod>/bin/install-hook.sh`(Claude 가 자기 확인 창 설정을 바꾸지 않도록). 승인 도장은 이 레포 세션 하나가 `approve.sh` 를 단독 실행해 guard-approval 확인 창으로 받는다. 범위 밖 세션은 `--wait` 로 기다리고 범위 안 세션 하나가 `--confirm` 확인 창을 띄운다(mod 가 그 세션에 지시). | 없음 — 번호 선택지 |
| 훅 등록, 입출력 변환 | `.claude/settings.json` → 어댑터 `.claude/hooks/policy.py <검사>` → 공통 검사 `.ai-agent-common/hooks/<검사>.sh` | `.codex/hooks.json` → 어댑터 `.codex/hooks/policy.py <이벤트>` 가 `.claude/settings.json` 에 등록된 검사를 같은 순서로 실행한다(파일 편집 `apply_patch` 는 패치 헤더의 경로를 편집 대상으로 넘긴다). 처음 한 번 프로젝트를 신뢰하고 `/hooks` 에서 훅을 신뢰해야 동작한다(`.codex/hooks.json` 이 바뀌면 다시, 확인은 `python3 .codex/hooks/trust-check.py`) |
| 하위 에이전트, worker | 지금 세션의 에이전트를 따른다(Claude 세션이면 claude) | 지금 세션의 에이전트를 따른다(Codex 세션이면 codex). 환경변수로 판별하지 않는다 |

본문에서 "Claude는 ~하지 않는다"처럼 Claude를 주어로 쓴 규칙(승인, 원장, 도장 파일)은 Codex 에도 그대로 적용된다. 훅을 새로 등록하거나 고칠 때는 `.ai-agent-common/hooks/`(에이전트와 무관한 검사 본문, [훅 검사 규약](README.md#훅-검사-규약))과 `.claude/settings.json`(등록)만 고친다(Codex 쪽은 어댑터가 같은 등록을 읽는다). 에이전트 입출력 형식이 바뀔 때만 `.claude/hooks/policy.py`, `.codex/hooks/policy.py` 를 고친다. skill, 규칙 문서, 훅 검사는 `.ai-agent-common/` 의 원본을 고치고 `.claude/skills`, `.agents/skills` 의 링크는 건드리지 않는다. `ego-browser` skill 만 외부 설치 도구(skills.sh)가 `.agents/skills/ego-browser` 에 직접 설치한다.

## 사용자 확인 방식
- 사용자 확인이 필요하면 **`AskUserQuestion` 선택지 창을 먼저 쓴다**(Codex 는 위 표의 번호 선택지 텍스트). 텍스트로 "~할까요?"라고 묻고 답을 기다리는 방식은 선택지로 나타내기 어려운 자유 입력이 필요할 때만 쓴다. 명령 실행 자체를 사용자가 허용해야 하는 경우(rule-sync 승인)는 hook이 띄우는 권한 확인 창(ask)을 쓴다.

## 참고
- 저자 설정: `blog/authors.yml` · 태그 설정: `blog/tags.yml`
- 빌드/렌더 확인: `npm run build`, `npm start`.
