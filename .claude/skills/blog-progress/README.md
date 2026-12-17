# blog-progress

johny-dev 커밋 준비 상태를 Claude Code 화면에 보여 주는 mod 입니다. 커밋 훅(`require-rule-sync`·`require-polishing`·`check-git-account`)이 검사하는 항목을 커밋 전에 미리 보여 줄 뿐, 원장·글·설정은 읽기만 합니다. johny-dev 폴더에서 연 세션에서만 동작합니다.

## 설치

Claude Code 는 mod 를 사용자 범위 `~/.claude/skills/` 에서만 불러온다(프로젝트 `.claude/skills/` 의 mod 는 읽지 않음). PC 마다 한 번 링크를 건다. 새 세션부터 동작한다.

```bash
ln -sfn ~/Documents/johny-dev/.claude/skills/blog-progress ~/.claude/skills/blog-progress
```

## 보여 주는 것

- **입력창 위 표** (바뀐 파일이나 미처리 피드백이 있을 때): `피드백 │ 폴리싱 │ 승인 │ 계정 │ 바뀐 파일`. 칸은 이모지와 숫자만 씁니다: 피드백 `✅ 0`·`💬 3`(미처리 피드백 수), 폴리싱 `✅ 0`·`✏️ 3`(다듬을 곳 수), 승인 `✅`(확인됨)·`✍️`(rule-sync 승인 필요)·`✍️ 다시`(승인 뒤 파일이 바뀜). 뜻은 `/board` 범례에 있습니다. 모두 충족하면 테두리가 초록이고 `✅ 커밋 가능`.
- **`/board`**: 커밋 준비(`ready`)·바뀐 파일(`files`)·미처리 피드백(`feedback`)을 골라 테두리 표로 대화창에 출력합니다. `--pin` 이면 입력창 위에 고정합니다.
- **✍️ rule-sync 승인 카드**: 미처리 피드백이 0건이고 승인만 남으면 입력창 위에 대응표 카드를 보여 줍니다(버튼 없음). 승인은 Claude 가 저장소 최상위에서 `approve.sh` 를 단독으로 실행해 guard-approval 확인 창(Orca 입력 대기 중)으로 받습니다. `/board feedback` 화면에도 같은 카드가 나옵니다.
- **선택 대기**: 선택지 질문·계획 승인 창이 떠 있는 동안 입력창 위 대기 줄과 운영체제 알림.
- **승인 요청(확인 창)**: `bash ~/.claude/skills/blog-progress/bin/request-approval.sh --title "<무엇을>" [--detail "<근거>"]` 를 실행하면 사용자 설정 훅(`bin/confirm-hook.py`)이 그 탭에 Claude Code 확인 창을 띄운다(일반 권한 확인과 같아 Orca 에서 입력 대기 중). 허용 = 승인(종료코드 0), 거부 = 거절. 훅이 확인 창을 띄울 때 남긴 표시를 스크립트가 확인하므로, 훅 없이 실행되면 승인으로 보지 않는다(종료코드 2). mod 화면(카드 등)은 쓰지 않는다 — mod 의 tool.check 는 기본 보안 플러그인이 먼저 처리해 확인 창을 띄울 수 없다. 훅 등록은 사용자가 PC 마다 한 번: `! bash ~/.claude/skills/blog-progress/bin/install-hook.sh`.
- **받은 메시지 펼침**: 하위 에이전트·teammate·다른 세션이 보낸 메시지는 접힌 한 줄(`Message from @… (ctrl+o to expand)`) 대신 테두리 카드(`🤖 <에이전트>`·`📨 <세션>`)로 본문을 마크다운 포맷팅해 보여 줍니다(앞쪽 harness 안내 줄은 뺌). ctrl+o 로 펼친 화면은 그대로입니다.
- **하위 에이전트 결과 카드**: 리뷰 형식이 아닌 하위 에이전트 결과(포그라운드·백그라운드)를 그 실행 기록 아래 `🤖 하위 에이전트 결과` 카드로 보여 줍니다(성공 `✅`·실패 `❌`, 본문 전체 마크다운). `hooks/markdown.tsx`·`hooks/messages.tsx` 는 `table.tsx`·`board.ts` 처럼 세 mod 에 같은 사본을 둡니다.
- **초안 카드**: 작업용 경로(`/tmp`·scratchpad·`specs/`·`jira-sync/`)의 초안을 Write·Read 하거나, git commit 하거나, 받은 메시지에 그 경로가 나오면 그 실행 기록(메시지) 아래에 기본 펼침 카드로 보여 줍니다 — `📋 작업 지시서`(`specs/*.md`·`*-spec.md`·`[목표]`/`[대상]`/`[할 일]` 줄), `✍️ 커밋 메시지`(`git commit -F <파일>`·`-m`·heredoc, `commit-*.md` — 제목 줄 굵게), `🎫 Jira 본문/댓글 초안`(ADF JSON 을 마크다운으로 풂), `📄 Confluence 초안`(storage HTML 을 마크다운으로 풂), `💬 메시지 초안`(`slack-*.md`·`*-draft.md`·`draft*.md`), 그 밖 마크다운은 `📝 <파일명>`. 본문은 마크다운 포맷팅, 전부. 같은 파일은 최신 것만 보이고, 레포 문서·규칙·소스·블로그 원고(`*.mdx`)는 카드로 그리지 않습니다. `hooks/drafts.tsx` 는 세 mod 에 같은 사본입니다.
- **보드 머리글**: `/board` 화면 머리글 오른쪽에 `[↻ 새로고침]`(r)·`[✕ 고정 해제]`(x, 고정했을 때만). 제목과 버튼이 한 줄에 안 들어가면 버튼을 제목 아래 줄로 내리고, 그래도 좁으면 `[↻]`·`[✕]` 로 줄입니다(제목은 끝이 잘림). 고정 화면이 넓으면 맨 아래에 `[-] 를 누르면 이 영역을 접습니다` 안내를 보입니다 — `[-]` 는 Claude Code 가 입력창 위 영역에 그리는 접기 토글입니다. `hooks/header.tsx` 는 세 mod 에 같은 사본입니다.
- **표 열 폭**: 모든 표(상태표·`/board`·배포·카드 안 표·마크다운 표)는 열 폭을 내용에 맞춥니다 — 머리 글과 칸의 가장 긴 줄(이모지·한글은 두 칸)을 그 열의 폭으로 써서 긴 열(단계·PR·다음 등)은 넓게, 짧은 열(리뷰·Jira·worker 등)은 좁게. 넉넉하면 간격을 넓히고 남는 폭은 가장 넓은 열에, 모자라면 가장 넓은 열부터 줄이고 그래도 모자라면 정해 둔 순서로 열을 숨깁니다(공용 `hooks/table.tsx`).
- **카드는 다 펼침**: 대화 기록 안 카드(받은 메시지·하위 에이전트 결과·초안 등)의 제목·본문·항목은 `…` 로 자르지 않고 줄바꿈해 전부 보입니다. 원문이 2000줄을 넘을 때만 그 뒤를 `… n줄 더 (ctrl+o)` 로 줄입니다. 입력창 위 표의 칸은 표라서 칸 폭에서 자릅니다.

## 명령

| 명령 | 동작 |
|---|---|
| `/board` | 선택지 창에서 절을 골라(여러 개) 지금 대화창에 출력 |
| `/board ready,files,feedback` | 고른 절을 지금 대화창에 출력 |
| `/board … --pin` | 입력창 위에 고정 (계속 보이고 자동 갱신) |
| `/board --pin` | 선택지 창에서 절을 골라 고정 |
| `/board --off` | 고정 전체 해제 |
| `/board feedback --off` | 고정된 것 중 해당 절만 빼기 |
| `/board --help` | 사용법 |

절 이름(쉼표·띄어쓰기로 여러 개, 한글 가능): `ready`(준비) 피드백·폴리싱·승인·계정, `files`(파일) 바뀐 파일·폴리싱 지적, `feedback`(피드백) 미처리 피드백·승인 대응표.

## 읽는 곳

| 정보 | 출처 | 주기 |
|---|---|---|
| 미처리 피드백·rule-sync 승인 | `feedback.py status`·`pending`·`check` | 30초, 원장·승인·git 명령 직후 |
| 폴리싱 지적 | `scan-polishing.py --check blog/*.mdx static/diagrams/*.html` (전체 약 3초) | 30초 갱신 중 마지막 스캔이 2분 지났거나 글을 고친 뒤 |
| gh 계정 | `gh auth status` 활성 계정 | 30초 |
| 바뀐 파일 | `git status --porcelain` | 30초 |
