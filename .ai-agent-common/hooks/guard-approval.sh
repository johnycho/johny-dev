#!/usr/bin/env bash
# PreToolUse(Bash, Edit, Write, NotebookEdit) hook
# 승인 도장과 피드백 원장은 사용자만 바꿀 수 있다. Claude가 원장, 처리 결과, 도장 파일을 직접 읽고 쓰거나
# feedback.py approve를 실행하는 것을 막는다(처리 결과는 feedback.py resolve로만 붙인다).
# 승인(approve.sh)은 명령 전체가 정확히 일치할 때만 권한 확인 창(ask)을 띄우고, 사용자가 허용해야 실행된다.
# 다른 명령과 이어 붙이면 확인 창의 명령과 실제 실행이 달라질 수 있으므로 막는다.
input=$(cat)
tool=$(printf '%s' "$input" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("tool_name",""))')
if [ "$tool" = "Bash" ]; then
  target=$(printf '%s' "$input" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("tool_input",{}).get("command","").strip())')
  # 표준 형태는 공통 폴더 경로다. .claude/skills 쪽은 같은 스크립트로 가는 링크라 이전 형태도 받는다.
  if [ "$target" = "bash .ai-agent-common/skills/rule-sync/approve.sh" ] || [ "$target" = "bash .claude/skills/rule-sync/approve.sh" ]; then
    cat <<'JSON'
{"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "ask", "permissionDecisionReason": "rule-sync 승인: 대화에 보인 처리 결과 대응표를 확인했으면 허용하세요. 허용하면 승인 도장이 찍히고 커밋할 수 있습니다."}}
JSON
    exit 0
  fi
  # 상태 폴더는 .ai-agent-common/state/ 다. 옮기기 전 위치(.claude/feedback/)도 계속 막는다.
  pattern='approve\.sh|feedback\.py[[:space:]]+(approve|log)|rule-sync-stamp|\.ai-agent-common/state/|\.claude/feedback/'
else
  target=$(printf '%s' "$input" | python3 -c 'import json,sys; d=json.load(sys.stdin); t=d.get("tool_input",{}); print(t.get("file_path") or t.get("notebook_path") or "")')
  pattern='\.rule-sync-stamp|/\.ai-agent-common/state/|/\.claude/feedback/'
fi
if printf '%s' "$target" | grep -Eq "$pattern"; then
  echo "[johny-dev] 차단: 승인 도장과 피드백 원장은 사용자만 바꿀 수 있습니다." >&2
  echo "  - 처리 결과는 python3 .ai-agent-common/skills/rule-sync/feedback.py resolve 로 붙이고, 확인은 pending, table 로 한다" >&2
  echo "  - 대응표를 보여 준 뒤 'bash .ai-agent-common/skills/rule-sync/approve.sh' 를 다른 명령 없이 단독으로 실행하면 사용자에게 확인 창이 뜬다" >&2
  exit 2
fi
exit 0
