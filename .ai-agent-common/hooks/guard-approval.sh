#!/usr/bin/env bash
# 검사: 승인 도장, 피드백 원장 보호 (셸 명령, 파일 편집 직전)
# 입력, 결과는 훅 검사 규약(.ai-agent-common/README.md "훅 검사 규약")을 따른다.
# 승인 도장과 피드백 원장은 사용자만 바꿀 수 있다. 에이전트가 원장, 처리 결과, 도장 파일을 직접 읽고 쓰거나
# feedback.py approve를 실행하는 것을 막는다(처리 결과는 feedback.py resolve로만 붙인다).
# 승인(approve.sh)은 명령 전체가 정확히 일치할 때만 확인 필요(exit 3)를 내고, 사용자가 확인 창에서 허용해야 실행된다.
# 다른 명령과 이어 붙이면 확인 창의 명령과 실제 실행이 달라질 수 있으므로 막는다.
case "${HOOK_TOOL:-}" in
  shell)
    target="${HOOK_CMD:-}"
    target="${target#"${target%%[![:space:]]*}"}"
    target="${target%"${target##*[![:space:]]}"}"
    if [ "$target" = "bash .ai-agent-common/skills/rule-sync/approve.sh" ]; then
      echo "rule-sync 승인: 대화에 보인 처리 결과 대응표를 확인했으면 허용하세요. 허용하면 승인 도장이 찍히고 커밋할 수 있습니다."
      exit 3
    fi
    pattern='approve\.sh|feedback\.py[[:space:]]+(approve|log)|rule-sync-stamp|\.ai-agent-common/state/'
    ;;
  edit)
    target="${HOOK_PATHS:-}"
    pattern='\.rule-sync-stamp|/\.ai-agent-common/state/'
    ;;
  *) exit 0 ;;
esac
if printf '%s' "$target" | grep -Eq "$pattern"; then
  echo "[johny-dev] 차단: 승인 도장과 피드백 원장은 사용자만 바꿀 수 있습니다." >&2
  echo "  - 처리 결과는 python3 .ai-agent-common/skills/rule-sync/feedback.py resolve 로 붙이고, 확인은 pending, table 로 한다" >&2
  echo "  - 대응표를 보여 준 뒤 'bash .ai-agent-common/skills/rule-sync/approve.sh' 를 다른 명령 없이 단독으로 실행하면 사용자에게 확인 창이 뜬다" >&2
  exit 2
fi
exit 0
