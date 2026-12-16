#!/usr/bin/env python3
"""Claude Code 훅 어댑터. 사용법: policy.py <검사> [<검사>...]   (stdin: Claude 훅 JSON)

Claude 훅 입력을 정규화 입력(HOOK_* 환경변수)으로 바꿔 .ai-agent-common/hooks/<검사>.sh 를 차례로 실행하고,
결과를 Claude 훅 출력으로 바꾼다. 검사 본문과 규약은 .ai-agent-common/README.md "훅 검사 규약".

입력 변환
  hook_event_name UserPromptSubmit | PreToolUse | PostToolUse → HOOK_EVENT user_prompt | pre_tool | post_tool
  tool_name Bash                              → HOOK_TOOL=shell, HOOK_CMD=tool_input.command
  tool_name Edit | Write | NotebookEdit | MultiEdit → HOOK_TOOL=edit, HOOK_PATHS=tool_input.file_path 또는 notebook_path
  그 밖의 도구                                → HOOK_TOOL=other
  prompt, session_id                          → HOOK_PROMPT, HOOK_SESSION
  CLAUDE_PROJECT_DIR(없으면 이 파일 기준 저장소 최상위) → HOOK_PROJECT_DIR

결과 변환
  검사 exit 0          → exit 0 (검사의 stderr 는 그대로 전달)
  검사 exit 2 + stderr → exit 2 + stderr (차단, 첫 차단에서 멈춘다)
  검사 exit 3 + stdout → exit 0 + 확인 창 JSON {"hookSpecificOutput": {"permissionDecision": "ask", ...}}
  그 밖의 종료 코드    → exit 1 (훅 실행 오류, Claude 는 막지 않고 진행한다)
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
CHECKS = os.path.join(ROOT, ".ai-agent-common", "hooks")
EVENTS = {"UserPromptSubmit": "user_prompt", "PreToolUse": "pre_tool", "PostToolUse": "post_tool"}
EDIT_TOOLS = {"Edit", "Write", "NotebookEdit", "MultiEdit"}


def normalize(data):
    tool = data.get("tool_name") or ""
    t_in = data.get("tool_input") or {}
    event = data.get("hook_event_name") or ("UserPromptSubmit" if not tool and data.get("prompt") else "PreToolUse")
    env = {
        "HOOK_EVENT": EVENTS.get(event, "pre_tool"),
        "HOOK_TOOL": "other", "HOOK_CMD": "", "HOOK_PATHS": "",
        "HOOK_PROMPT": data.get("prompt") or "",
        "HOOK_SESSION": data.get("session_id") or "",
        "HOOK_PROJECT_DIR": os.environ.get("CLAUDE_PROJECT_DIR") or ROOT,
    }
    if tool == "Bash":
        env.update(HOOK_TOOL="shell", HOOK_CMD=str(t_in.get("command") or ""))
    elif tool in EDIT_TOOLS:
        env.update(HOOK_TOOL="edit", HOOK_PATHS=str(t_in.get("file_path") or t_in.get("notebook_path") or ""))
    return event, env


def main():
    try:
        data = json.load(sys.stdin)
    except ValueError:
        sys.stderr.write("[johny-dev] 훅 입력을 해석하지 못했습니다\n")
        sys.exit(1)
    event, hook_env = normalize(data)
    env = dict(os.environ, **hook_env)

    ask, failed = None, False
    for check in sys.argv[1:]:
        exe = os.path.join(CHECKS, check + ".sh")
        if not os.path.isfile(exe):
            sys.stderr.write(f"[johny-dev] 검사를 찾지 못했습니다: {check}\n")
            failed = True
            continue
        res = subprocess.run(["bash", exe], stdin=subprocess.DEVNULL, capture_output=True, text=True,
                             env=env, cwd=hook_env["HOOK_PROJECT_DIR"])
        if res.stderr:
            sys.stderr.write(res.stderr)
        if res.returncode == 2:
            sys.exit(2)
        if res.returncode == 3:
            ask = ask or res.stdout.strip()
        elif res.returncode != 0:
            failed = True

    if ask:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": event, "permissionDecision": "ask", "permissionDecisionReason": ask}},
                         ensure_ascii=False))
        sys.exit(0)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
