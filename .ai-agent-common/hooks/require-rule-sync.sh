#!/usr/bin/env bash
# 검사: 커밋 전 rule-sync 확인 (셸 명령 직전)
# 입력, 결과는 훅 검사 규약(.ai-agent-common/README.md "훅 검사 규약")을 따른다.
# 커밋 직전에 피드백 원장을 확인하고, 아니면 커밋을 막는다(git pre-commit 훅도 같은 검사를 한다).
# - 원장의 모든 사용자 메시지에 처리 결과가 붙었는가
# - 처리 결과를 사용자가 승인했고(approve.sh 실행 시 뜨는 확인 창에서 허용), 승인 뒤 파일이 바뀌지 않았는가
# - 단어 피드백 회귀 테스트를 스캐너가 모두 잡는가, 반영 위치에 내용이 있는가

[ "${HOOK_TOOL:-}" = shell ] || exit 0

# 커밋 명령이 아니면 즉시 통과(git 옵션이 사이에 있어도 잡는다. 다른 경로는 pre-commit이 막는다)
printf '%s' "${HOOK_CMD:-}" | grep -Eq 'git([[:space:]]+-[cC][[:space:]]+[^[:space:]]+|[[:space:]]+--[a-z-]+(=[^[:space:]]+)?)*[[:space:]]+commit' || exit 0

root="${HOOK_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
out=$(python3 "$root/.ai-agent-common/skills/rule-sync/feedback.py" check 2>&1) && exit 0

echo "[johny-dev] 커밋 차단: rule-sync 확인을 통과하지 못했습니다." >&2
printf '%s\n' "$out" | head -30 >&2
echo "다음 순서로 진행한 뒤 커밋을 다시 시도하세요(임의로 갱신하지 말 것):" >&2
echo "  1) feedback.py pending 으로 미처리 메시지를 보고, .ai-agent-common/skills/rule-sync/SKILL.md 절차대로 규칙 갱신안을 만든다" >&2
echo "  2) 갱신안을 사용자에게 보여 주고 확인을 받은 뒤 반영하고, 메시지마다 feedback.py resolve 로 처리 결과를 붙인다" >&2
echo "  3) feedback.py table 대응표를 보여 주고, 'bash .ai-agent-common/skills/rule-sync/approve.sh' 를 단독으로 실행한다(사용자에게 확인 창이 뜬다)" >&2
echo "  4) 커밋을 다시 시도한다" >&2
exit 2
