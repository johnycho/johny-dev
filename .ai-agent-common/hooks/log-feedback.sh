#!/usr/bin/env bash
# 검사: 사용자 메시지 기록 (사용자 메시지를 받을 때)
# 입력, 결과는 훅 검사 규약(.ai-agent-common/README.md "훅 검사 규약")을 따른다. 막지 않는다(항상 exit 0).
# 사용자 메시지를 받을 때마다 피드백 원장(.ai-agent-common/state/feedback/ledger.jsonl)에 원문 그대로 추가한다.
# 에이전트의 기억이나 컨텍스트 압축과 무관하게 모든 메시지가 남고, 처리 결과가 붙지 않은 메시지가 있으면 커밋이 막힌다.
[ "${HOOK_EVENT:-}" = user_prompt ] || exit 0
root="${HOOK_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
python3 -c 'import json, os; print(json.dumps({"prompt": os.environ.get("HOOK_PROMPT", ""), "session_id": os.environ.get("HOOK_SESSION", "")}, ensure_ascii=False))' \
  | python3 "$root/.ai-agent-common/skills/rule-sync/feedback.py" log || true
exit 0
