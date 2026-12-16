#!/usr/bin/env bash
# 사용자 승인 전용: rule-sync 처리 결과 대응표를 검토한 뒤 실행한다.
# 에이전트가 저장소 최상위에서 단독 명령으로 실행하면 검사 guard-approval.sh가 확인 필요를 내고 사용자에게 확인 창이 뜬다
# (확인 창을 띄우는 방법은 에이전트마다 다르다. RULES.md 의 "에이전트별 차이"). 사용자가 허용해야 실행된다.
# 사용자가 직접 실행해도 된다. 다른 명령과 이어 붙이거나 다른 형태로 부르면 guard-approval.sh가 막는다.
# 미처리 메시지, 회귀 테스트 실패, 반영 위치 누락이 있으면 승인하지 않는다.
# 승인하면 현재 파일 상태와 처리 결과를 도장으로 남기고, 이 뒤에 무엇이든 바뀌면 커밋이 다시 막힌다.
root="$(cd "$(dirname "$0")/../../.." && pwd)"
exec python3 "$root/.ai-agent-common/skills/rule-sync/feedback.py" approve
