# .ai-agent-common — 프로젝트 규칙 중앙 관리

johny-dev 기술 블로그 작업 규칙을 **wiki(참조) · skill(절차) · hook(자동 검증)** 으로 분리해 한곳에서 관리한다. Claude Code 와 Codex 가 같은 원본을 읽는다(에이전트별 차이는 [RULES.md](RULES.md)).

## 구조
```
.ai-agent-common/         ← 공통 원본(에이전트와 무관)
├── RULES.md               ← 규칙 색인(저장소 최상위 CLAUDE.md, AGENTS.md 가 이 파일로 가는 링크)
├── README.md              ← 이 문서 (구조 색인)
├── state/                 ← rule-sync 상태(피드백 원장, 승인 도장) — 로컬 전용, git 미추적
├── wiki/                  ← 참조 문서(규칙의 "무엇/왜")
│   ├── blog-authoring.md      · 게시글(.mdx) 작성 상세 규칙
│   ├── wiki-authoring.md      · wiki 문서 작성 규칙
│   ├── common-authoring.md    · 게시글·wiki 공통 규칙(코드 예시 스타일 등)
│   ├── word-choice.md         · 단어 순화(지양→권장) — blog-polishing이 SSOT로 사용
│   ├── phrasing-style.md      · 문장·문체 규칙 — blog-polishing이 SSOT로 사용
│   ├── spring-boot-updates.md · 스프링 부트 업데이트 시리즈(3.2.0 이후) 소스·범위·주제 규칙
│   ├── about-resume.md        · 소개 페이지(/about)·이력서 PDF 수정 규칙(단일 원천 data.ts·Rezumi 피드백·PDF 페이지 검증)
│   ├── git-account.md         · Git 계정(johnycho) 정책
│   └── vercel-deploy.md       · Vercel 배포(tools/johny-utils) 정책·환경변수
├── skills/                ← 실행 절차(규칙의 "어떻게", 호출형)
│   ├── blog-post/SKILL.md          · 마크다운 초안 → 블로그 게시글 변환 절차 (/blog-post)
│   ├── trend-post-spring/SKILL.md   · 스프링 부트 변화 조사 → 주제별 게시글 (/trend-post-spring)
│   ├── trend-post-java/SKILL.md     · Java/JDK 동향(JEP·신버전·preview → OpenJDK 검증) 게시글 (/trend-post-java)
│   ├── trend-post-backend/SKILL.md  · 백엔드 최신 동향(GeekNews 등 발굴 → 1차 소스 검증) 게시글 (/trend-post-backend)
│   ├── trend-post-ai/SKILL.md       · AI 개발 활용 동향(LLM 방법론·도구·MCP·하네스 → 공식 소스 검증) 게시글 (/trend-post-ai)
│   ├── diagram-static/SKILL.md      · [보관, 미사용] 정적 다이어그램(C4-PlantUML→PlantUML→Mermaid, Kroki SVG)
│   ├── diagram-svg/SKILL.md         · 손수 작성 SVG 개념도(겹침 범위·축/공간 배치형, 레이아웃 완전 통제) (/diagram-svg)
│   ├── chart-canvas/SKILL.md        · 지표·추이 Canvas 애니메이션(MonitorCharts) (/chart-canvas)
│   ├── diagram-archify/SKILL.md     · [보관, 미사용] 인터랙티브 다이어그램(archify → iframe 임베드)
│   ├── blog-review/SKILL.md         · 작성한 글을 단어·작성·MDX·다이어그램 규칙으로 검토·피드백 (/blog-review)
│   ├── blog-polishing/SKILL.md      · 단어·문장 규칙(SSOT)으로 글 표현을 실제로 다듬어 수정 (/blog-polishing)
│   ├── rule-sync/SKILL.md          · 커밋 전 피드백과 규칙 대조, 빠진 규칙 추가, 블로그 전체 적용 (/rule-sync)
│   ├── resume-verify/SKILL.md      · 소개 페이지·이력서 PDF 수정·검증(+Rezumi 피드백·PDF 검증) (/resume-verify)
│   └── deploy-utils/SKILL.md       · tools/johny-utils Vercel 프로덕션 배포 (/deploy-utils)
└── hooks/                 ← 자동 검증/강제(검사 본문, 에이전트와 무관 — 아래 "훅 검사 규약")
    ├── check-git-account.sh   · 커밋·푸시 시 johnycho 계정인지 검증(셸 명령 직전)
    ├── require-polishing.sh  · 커밋 시 블로그 전체를 폴리싱 스캔해 처리 안 된 지적이 남으면 차단(셸 명령 직전)
    ├── require-rule-sync.sh  · 커밋 시 피드백 원장 검사(feedback.py check) 실패면 차단(셸 명령 직전)
    ├── log-feedback.sh       · 사용자 메시지를 피드백 원장에 원문 그대로 기록(사용자 메시지)
    ├── guard-approval.sh     · 에이전트가 승인 실행, 원장, 승인 도장 파일을 건드리면 차단, 승인 명령은 확인 필요(셸 명령, 파일 편집 직전)
    ├── worktree_state.py     · 작업 트리 상태 해시(승인 도장과 비교용, feedback.py 가 쓴다)
    └── restore-git-account.sh · push 후 기본 계정 johny-cho로 자동 원복(셸 명령 실행 뒤)
```
에이전트별 훅 입출력 변환(어댑터)은 이 폴더가 아니라 `.claude/hooks/`, `.codex/hooks/` 에 있다.
에이전트별 폴더와 설정은 아래 [에이전트 설정 구조](#에이전트-설정-구조)에 정리한다.

## 훅 검사 규약
`hooks/*.sh` 는 에이전트 훅 형식(JSON 입력, 출력 JSON)을 모른다. 어댑터가 에이전트 훅 입력을 아래 정규화 입력(환경변수)으로 바꿔 검사를 실행하고, 결과 코드를 에이전트 훅 출력으로 바꾼다. stdin 은 비어 있다.

| 정규화 입력 | 값 |
|---|---|
| `HOOK_EVENT` | `pre_tool`(도구 실행 직전), `post_tool`(도구 실행 뒤), `user_prompt`(사용자 메시지) |
| `HOOK_TOOL` | `shell`(셸 명령), `edit`(파일 편집), `other` |
| `HOOK_CMD` | 셸 명령 원문(`shell`) |
| `HOOK_PATHS` | 편집 대상 절대 경로, 줄바꿈 구분(`edit`, 여러 개일 수 있다) |
| `HOOK_PROMPT`, `HOOK_SESSION` | 사용자 메시지 원문, 세션 id(`user_prompt`) |
| `HOOK_PROJECT_DIR` | 저장소 최상위 |

| 결과 | 뜻 | Claude(`.claude/hooks/policy.py`) | Codex(`.codex/hooks/policy.py`) |
|---|---|---|---|
| exit 0 | 통과(stderr 는 안내로 전달) | exit 0 | exit 0 |
| exit 2 + stderr | 차단 | exit 2 + stderr | `PreToolUse` 는 `permissionDecision: "deny"` JSON, 그 밖은 exit 2 |
| exit 3 + stdout(사유) | 사용자 확인 필요 | 확인 창 `permissionDecision: "ask"` JSON | 명령이 `.codex/rules` 에서 `prompt` 로 잡히는 단독 형태면 통과(rules 확인 창), 아니면 차단하고 표준 형태를 안내 |
| 그 밖 | 검사 실행 오류 | exit 1(막지 않는다) | stderr 만 전달(막지 않는다) |

검사 목록과 순서는 `.claude/settings.json` 등록(`.claude/hooks/policy.py <검사>`)이 정본이고, Codex 어댑터는 같은 등록을 이벤트, matcher(셸 → `Bash`, 편집 → `Edit`)별로 읽는다.

## 에이전트 설정 구조
내용은 `.ai-agent-common/` 에만 작성하고, 에이전트별 폴더에는 등록 설정, 훅 입출력 변환(어댑터), 링크만 배치한다.

### 폴더
표시: **원본** 내용을 고치는 곳, **등록** 원본을 에이전트와 git 에 연결하는 설정, **링크** 심볼릭 링크, **로컬** git 미추적
```
johny-dev/
├── CLAUDE.md                    링크 → .ai-agent-common/RULES.md
├── AGENTS.md                    링크 → .ai-agent-common/RULES.md
├── .ai-agent-common/
│   ├── RULES.md                 원본  규칙 색인
│   ├── README.md                원본  이 문서
│   ├── skills/<이름>/           원본  SKILL.md, 검사 스크립트(scan-polishing.py, feedback.py, approve.sh)
│   ├── hooks/                   원본  훅 검사 본문(*.sh, 에이전트와 무관), worktree_state.py
│   ├── wiki/                    원본  참조 규칙
│   └── state/                   로컬  피드백 원장, 승인 도장
├── .claude/
│   ├── settings.json            등록  Claude 훅 목록(검사 이름과 순서의 정본, Codex 어댑터도 읽는다)
│   ├── hooks/policy.py          원본  Claude 전용 훅 입출력 변환(Claude JSON ↔ 정규화 입력, 결과 코드)
│   ├── settings.local.json      로컬  개인 권한 허용 목록
│   └── skills/<이름>            링크 → ../../.ai-agent-common/skills/<이름>
│       ├── ego-browser          링크 → ../../.agents/skills/ego-browser (로컬)
│       └── blog-progress/       원본  Claude 전용 mod: 입력창 위 커밋 준비 상태 표·/blog·승인 대기 표시(사용법은 그 폴더 README)
├── .codex/
│   ├── hooks.json               등록  Codex 훅 목록(모든 이벤트를 hooks/policy.py 로 보낸다)
│   ├── hooks/policy.py          원본  Codex 전용 훅 입출력 변환(Codex JSON, apply_patch ↔ 정규화 입력, 결과 코드)
│   ├── hooks/trust-check.py     원본  Codex 훅 신뢰가 지금 hooks.json 내용과 맞는지 확인(--trust 로 기록)
│   └── rules/johny-dev.rules    등록  확인 창(prompt)을 띄울 명령
├── .agents/skills/<이름>        링크 → ../../.ai-agent-common/skills/<이름>
│   └── ego-browser/             로컬  외부 도구(skills.sh)가 설치한 실제 폴더(skills-lock.json)
└── .githooks/pre-commit         등록  git 훅(core.hooksPath=.githooks)
```

### 참조 관계
| 참조하는 쪽 | 방식 | 가리키는 곳 | 사용하는 쪽 |
|---|---|---|---|
| `CLAUDE.md` | 링크 | `.ai-agent-common/RULES.md` | Claude |
| `AGENTS.md` | 링크 | `.ai-agent-common/RULES.md` | Codex |
| `.claude/skills/<이름>` | 링크 | `.ai-agent-common/skills/<이름>` | Claude |
| `.agents/skills/<이름>` | 링크 | `.ai-agent-common/skills/<이름>` | Codex |
| `.claude/settings.json` | 설정 안 경로 | `.claude/hooks/policy.py <검사>` | Claude |
| `.claude/hooks/policy.py` | 실행(정규화 입력) | `.ai-agent-common/hooks/<검사>.sh` | Claude |
| `.codex/hooks.json` | 설정 안 경로 | `.codex/hooks/policy.py <이벤트>` | Codex |
| `.codex/hooks/policy.py` | 설정 읽기 → 실행(정규화 입력) | `.claude/settings.json` 의 같은 검사 목록, `.ai-agent-common/hooks/<검사>.sh` | Codex |
| `.ai-agent-common/hooks/guard-approval.sh` | 결과 exit 3(확인 필요) | `approve.sh` 실행 전 확인 창(Claude 는 어댑터가 `ask` 로, Codex 는 아래 rules) | Claude, Codex |
| `.codex/rules/johny-dev.rules` | 설정 안 명령 형태 | `approve.sh` 실행 전 확인 창 | Codex |
| `hooks/log-feedback.sh` | 실행 | `skills/rule-sync/feedback.py log` | Claude, Codex(어댑터) |
| `hooks/require-polishing.sh`, `hooks/require-rule-sync.sh` | 실행 | `skills/blog-polishing/scan-polishing.py`, `skills/rule-sync/feedback.py` | Claude, Codex(어댑터) |
| `.githooks/pre-commit` | 실행 | 위와 같은 두 검사 스크립트 | git(에이전트 무관) |

### 무엇을 고칠 때 어디를 고치나
| 고칠 것 | 고치는 곳 |
|---|---|
| 규칙, skill, wiki, 훅 내용 | `.ai-agent-common/` 원본만. `.claude/skills`, `.agents/skills` 링크는 건드리지 않는다 |
| 훅 추가, 순서 | `.ai-agent-common/hooks/<검사>.sh`(훅 검사 규약대로 정규화 입력만 읽는다) + `.claude/settings.json` 에 `python3 "$CLAUDE_PROJECT_DIR/.claude/hooks/policy.py" <검사>` 로 등록. Codex 는 어댑터가 같은 등록을 읽으므로 `.codex/hooks.json` 은 고치지 않는다 |
| `.codex/hooks.json` | 고친 뒤 `python3 .codex/hooks/trust-check.py` 로 신뢰 상태를 확인한다(바뀐 직후는 `modified` 가 정상). 내용을 확인했으면 Codex `/hooks` 에서 다시 신뢰하거나 `--trust` 로 기록한다 |
| 에이전트 훅 입출력 형식 | `.claude/hooks/policy.py`(Claude), `.codex/hooks/policy.py`(Codex)만. 검사 본문은 고치지 않는다 |
| 확인 창이 필요한 명령 | 검사가 exit 3 + 사유를 내도록 `guard-approval.sh` 에 추가(Claude 는 어댑터가 `ask` 로 바꾼다) + Codex 는 `.codex/rules/johny-dev.rules` 에 `prompt` 로 등록 |
| 새 skill | `.ai-agent-common/skills/<이름>/SKILL.md`(머리말 `name`, `description` 필수) + `.claude/skills/<이름>`, `.agents/skills/<이름>` 링크 추가. 본문 경로는 레포 루트 기준으로 작성한다(링크를 거쳐 읽히므로 `../../` 상대 경로는 `.claude/`, `.agents/` 기준으로 해석되어 대상 파일을 찾지 못한다) |

### 레포 밖(사용자 범위) 설정
| 설정 | 위치 | 언제 |
|---|---|---|
| Codex 프로젝트 신뢰 | `~/.codex/config.toml` 의 `[projects."<레포 경로>"] trust_level = "trusted"` | 처음 한 번 |
| Codex 훅 신뢰(`/hooks`) | `~/.codex/config.toml` 의 `[hooks.state."<레포 경로>/.codex/hooks.json:<이벤트>:…"] trusted_hash` | 처음 한 번, `.codex/hooks.json` 이 바뀌면 다시. 확인은 `python3 .codex/hooks/trust-check.py` |
| git 훅 경로 | 레포의 `.git/config`(`git config core.hooksPath .githooks`) | 새 클론마다 한 번 |

### Codex 훅 신뢰 확인 — `.codex/hooks/trust-check.py`
Codex 는 `.codex/hooks.json` 의 훅을 신뢰 기록(해시)이 지금 내용과 맞을 때만 실행한다. 이 스크립트는 해시를 직접 계산하지 않고 `codex app-server` 의 `hooks/list` 로 이 레포 `.codex/hooks.json` 에서 온 훅의 상태(`trusted`, `untrusted` 기록 없음, `modified` 기록은 있지만 내용이 바뀜, `managed`)를 묻는다.

```bash
python3 .codex/hooks/trust-check.py           # 상태 출력. trusted 가 아닌 훅이 있으면 exit 1 과 다시 신뢰하라는 안내
python3 .codex/hooks/trust-check.py --trust   # ~/.codex/config.toml 백업 후, 이 레포 훅 중 trusted 가 아닌 것을 Codex 의 현재 해시로 신뢰 기록(/hooks 신뢰와 같은 기록)
```
codex 가 없으면 건너뛴다(exit 0). `.codex/hooks.json` 을 바꾼 커밋 뒤에 실행한다.

### 에이전트별 호출 차이
skill 호출은 Claude `/이름`, Codex `$이름`. 사용자 확인은 Claude `AskUserQuestion` 선택지 창, Codex 번호 선택지 텍스트(상세는 [RULES.md](RULES.md) 의 "에이전트별 차이").

## 사용
- **게시글 작성**: `/blog-post` 스킬 호출 또는 "블로그 글 추가해줘" → skill이 wiki 규칙을 따름.
- **다이어그램·시각화**: 블로그 그림은 **손수 SVG(`/diagram-svg`)만** 쓴다. 지표·추이 애니메이션은 `/chart-canvas`. PlantUML, Mermaid, archify(`/diagram-static`, `/diagram-archify`)는 보관, 미사용이며 새로 쓰면 스캐너가 지적한다. 예외로 SCM 글만 anatomy 인터랙티브 등각 모형(`~/.claude/skills/anatomy`, 빌드 `tools/anatomy/`, 삽입 `<AnatomyEmbed>`)을 함께 쓴다.
- **스프링 부트 시리즈**: `/trend-post-spring` 호출 또는 "스프링부트 업데이트 글 써줘" → 공식 소스 조사 후 blog-authoring 규칙대로 작성.
- **백엔드 동향 글**: `/trend-post-backend` 호출 또는 "백엔드 동향 글 써줘/이 기사로 블로그" → GeekNews 등에서 주제 발굴 → **1차 소스로 사실 검증** 후 johny-dev 톤으로 작성(스프링 전용은 위 스킬).
- **Java/JDK 동향 글**: `/trend-post-java` 호출 또는 "자바 최신 동향/이 JEP로 블로그" → OpenJDK JEP·Inside Java 등 1차 소스로 검증(preview/final·버전 명시) 후 작성.
- **AI 개발 활용 동향 글**: `/trend-post-ai` 호출 또는 "AI 개발 활용 동향/클로드·코딩 에이전트로 자동화/MCP 정리" → Anthropic·OpenAI·MCP 등 **공식 소스로 검증**하고 마케팅·과장 배제, 한계·리스크까지 담아 작성.
- **작성 후 리뷰(필수)**: `/blog-review` 호출 또는 "블로그 리뷰" → 단어·작성·MDX·다이어그램·코드 정렬·인용 규칙으로 검토·피드백(모든 작성 스킬은 완료 전 이 리뷰를 거친다).
- **표현 다듬기**: `/blog-polishing` 호출 또는 "이 글 다듬어줘/지양어 정리/문체 통일" → 단어·문장 규칙을 SSOT로 읽어 표현을 실제로 수정(리뷰가 지적이면 이건 수정).
- **커밋 전 규칙 동기화(필수)**: 커밋 요청을 받으면 `/rule-sync`를 먼저 실행 → 이번 작업의 피드백이 word-choice, phrasing-style, blog-authoring, 그림 스킬, 스캔 스크립트에 반영됐는지 확인하고, 빠진 것을 추가해 블로그 전체에 적용한 뒤 커밋한다.
- **소개 페이지·이력서 수정/검증**: `/resume-verify` 호출 또는 "소개페이지 수정/이력서 내용 바꿔/이력서 검증" → 내용은 `data.ts`만 고치고, Rezumi 피드백 반영 + PDF 페이지 오버플로 최종 확인(about-resume.md 규칙)을 필수로 거친다.
- **규칙 확인/수정**: `wiki/` 문서를 본다. 규칙이 바뀌면 wiki를 갱신하고, 절차가 바뀌면 skill을, 자동화가 바뀌면 hook을 수정.
- **hook(폴리싱, 규칙 동기화 강제)**: 커밋 명령 직전에 두 가지를 확인하고, 아니면 커밋을 막는다.
  - **블로그 전체** `blog/*.mdx`와 `static/diagrams/*.html`을 `scan-polishing.py --check`로 스캔해 처리되지 않은 지적이 0건인지. 지적은 고치거나, 문맥상 규칙 예외면 사유와 함께 `allowlist.tsv`에 등록(`--allow`)해야 사라진다(등록은 그 줄 내용에 묶여, 줄이 바뀌면 다시 검토 대상).
  - **피드백 원장**(`rule-sync/feedback.py check`): 사용자 메시지(자동 기록, `.ai-agent-common/state/feedback/`, 로컬 전용) 모두에 처리 결과가 붙었는지, 사용자가 `approve.sh`로 승인했고 그 뒤 파일이 바뀌지 않았는지(`.ai-agent-common/state/.rule-sync-stamp`), 단어 피드백 회귀 테스트(`blog-polishing/regression.tsv`)를 스캐너가 모두 잡는지
  - 같은 검사를 git `pre-commit`(`.githooks/`)도 해서 터미널, IDE 커밋도 막는다. 새 클론은 `git config core.hooksPath .githooks` 한 번 실행
  - 순서: 글 수정 → `/blog-polishing`(지적 0건까지) → `/rule-sync`(메시지마다 `resolve`) → 대응표를 보여 주고 `approve.sh` 단독 실행 → 사용자가 권한 확인 창에서 허용 → 커밋
  - **막히면 임의로 바꾸지 않는다.** 고칠 것, 예외로 둘 것(사유), 규칙 갱신안을 사용자에게 보여 주고 **선택지 질문 도구(Claude `AskUserQuestion`, Codex 는 RULES.md 의 에이전트별 차이대로)로 확인을 받은 뒤** 반영하고, 커밋을 다시 시도한다.
- **hook**: `git commit`/`git push` 시 gh 활성 계정이 johnycho가 아니면 차단·안내(PreToolUse). `git push`가 끝나면 기본 계정 johny-cho로 자동 원복(PostToolUse). (`settings.json`에 등록)

## 참고
- 저장소 루트 `CLAUDE.md`는 개요와 이 폴더로의 포인터 역할만 한다(상세는 여기).
- `settings.local.json`은 개인용(gitignore).
