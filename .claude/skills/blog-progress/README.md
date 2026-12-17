# blog-progress

johny-dev 커밋 준비 상태를 Claude Code 화면에 보여 주는 mod 입니다. 커밋 훅(`require-rule-sync`·`require-polishing`·`check-git-account`)이 검사하는 항목을 커밋 전에 미리 보여 줄 뿐, 원장·글·설정은 읽기만 합니다. johny-dev 폴더에서 연 세션에서만 동작합니다.

## 설치

Claude Code 는 mod 를 사용자 범위 `~/.claude/skills/` 에서만 불러온다(프로젝트 `.claude/skills/` 의 mod 는 읽지 않음). PC 마다 한 번 링크를 건다. 새 세션부터 동작한다.

```bash
ln -sfn ~/Documents/johny-dev/.claude/skills/blog-progress ~/.claude/skills/blog-progress
```

## 보여 주는 것

- **🙋 승인 요청 카드**: Claude 세션이 `bash ~/.claude/skills/blog-progress/bin/request-approval.sh --title "<무엇을>" [--detail "<내용>"]` 로 요청하면 johny-dev 범위의 모든 세션 입력창 위에 [승인]·[거절] 카드가 뜨고 운영체제 알림이 한 번 간다. 누르면 결과는 요청한 세션에 간다. 한 세션에서 누르면 다른 세션의 카드도 사라진다. `--wait` 를 붙이면 요청한 Claude 가 턴을 끝내지 않고 결정을 기다려 Orca 상태가 "작업 중"으로 유지된다(승인 0·거절 1·9분 경과 3 → `--wait-id <요청ID>`). 기다리는 동안 Orca 작업 공간은 안 읽음 + 메모 "🙋 승인 대기".

- **입력창 위 표** (바뀐 파일이나 미처리 피드백이 있을 때): `피드백 │ 폴리싱 │ 승인 │ 계정 │ 바뀐 파일`. 모두 충족하면 테두리가 초록이고 `✅ 커밋 가능`.
- **`/blog`**: 커밋 준비·바뀐 파일(파일별 폴리싱 지적)·미처리 피드백 표를 대화창에 출력합니다. `--pin` 이면 입력창 위에 고정, `--off` 해제, `--help` 사용법.
- **rule-sync 승인 카드**: 미처리 피드백이 0건이고 승인만 남으면 입력창 위에 대응표와 **[승인]**·**[나중에]** 버튼 카드를 띄우고 운영체제 알림을 한 번 보냅니다. [승인]을 누르면 mod 가 `approve.sh` 를 실행해 도장을 찍습니다(사람이 눌러야만 승인됨). `/blog` 화면에도 같은 카드가 나옵니다.
- **승인 완료 자동 알림**: Claude 가 승인을 요청할 때 `bash .claude/skills/blog-progress/bin/request-approval.sh` 로 자기 세션을 등록해 두면, 카드에서 [승인]을 누르는 즉시 그 세션에 "✅ 승인 완료"를 보낸다(같은 세션이면 프롬프트, 다른 세션이면 메시지). 등록한 세션이 없으면 아무것도 보내지 않는다(커밋을 요청하지 않은 세션이 저절로 커밋하지 않도록).
- **승인·선택 대기**: 선택지 질문·계획 승인·명령 확인 창(예: `approve.sh`)이 떠 있는 동안 입력창 위 대기 줄과 운영체제 알림.

## 명령

| 명령 | 동작 |
|---|---|
| `/blog` | 커밋 준비·바뀐 파일·미처리 피드백 표를 대화창에 출력 |
| `/blog --pin` | 같은 표를 입력창 위에 고정 (계속 보이고 자동 갱신) |
| `/blog --off` | 고정 해제 |
| `/blog --help` | 사용법 |

## 읽는 곳

| 정보 | 출처 | 주기 |
|---|---|---|
| 미처리 피드백·rule-sync 승인 | `feedback.py status`·`pending`·`check` | 30초, 원장·승인·git 명령 직후 |
| 폴리싱 지적 | `scan-polishing.py --check blog/*.mdx static/diagrams/*.html` (전체 약 3초) | 2분, 글을 고친 뒤 다음 30초 갱신 |
| gh 계정 | `gh auth status` 활성 계정 | 30초 |
| 바뀐 파일 | `git status --porcelain` | 30초 |
