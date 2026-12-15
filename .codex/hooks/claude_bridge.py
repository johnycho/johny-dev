#!/usr/bin/env python3
"""Codex 훅 입력을 Claude 형식으로 바꿔 .claude/settings.json 에 등록된 훅을 그대로 실행한다.

훅 검사 스크립트 원본은 .ai-agent-common/hooks/ 에 있고, 이 파일은 Codex 전용 입출력 변환만 한다.

사용법: claude_bridge.py <이벤트>   (stdin: Codex 훅 JSON)
  이벤트: UserPromptSubmit | PreToolUse | PostToolUse

훅 목록은 .claude/settings.json 을 읽는다(여기에 따로 적지 않는다). 같은 이벤트의 matcher 묶음을
등록된 순서대로 돌고, matcher 는 Claude 도구 이름(Bash, Edit, Write)에 대해 전체 일치로 비교한다.

입력 변환
  Bash                → 그대로(tool_name "Bash", tool_input.command)
  apply_patch         → 패치 헤더의 경로마다 Claude 입력 하나
                         *** Add File:    → Write (file_path 절대 경로, content)
                         *** Update File: → Edit  (file_path 절대 경로, old_string, new_string)
                         *** Delete File: → Edit  (file_path 절대 경로)
                         *** Move to:     → Edit  (옮겨 갈 경로)
  UserPromptSubmit    → 그대로(prompt, session_id 이름이 같다)
  그 밖의 도구        → 훅을 실행하지 않고 통과
  CLAUDE_PROJECT_DIR  = 이 스크립트 위치 기준 저장소 최상위(환경변수로 에이전트를 판별하지 않는다)

결과 변환
  훅 exit 2                         → 차단(deny JSON + stderr, 남은 훅은 실행하지 않는다)
  훅 stdout 의 permissionDecision
    deny                            → 차단
    ask                             → Codex 훅은 확인 창을 띄우지 못한다. 명령이 .codex/rules/*.rules 에서
                                      prompt 로 잡히는 형태면 통과시켜 rules 확인 창에 맡기고, 아니면 차단하고
                                      단독 표준 형태로 다시 실행하라고 안내한다
  그 밖의 종료 코드                 → Claude 와 같이 막지 않고 stderr 만 전달한다
"""
import glob
import json
import os
import re
import shlex
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
SETTINGS = os.path.join(ROOT, ".claude", "settings.json")
RULES_DIR = os.path.join(ROOT, ".codex", "rules")
SHELL_TOOLS = {"Bash", "shell", "local_shell", "exec_command", "shell_command", "unified_exec"}
PATCH_HEADER = re.compile(r"^\*\*\* (Add File|Update File|Delete File|Move to): (.+?)\s*$")


def patch_inputs(data):
    """apply_patch 입력을 경로마다 Claude Edit, Write 입력으로 나눈다."""
    tool_input = data.get("tool_input") or {}
    patch = tool_input.get("command") or tool_input.get("patch") or tool_input.get("input") or ""
    if isinstance(patch, list):
        patch = "\n".join(str(p) for p in patch)
    base = data.get("cwd") or os.getcwd()
    workdir = tool_input.get("workdir") or ""
    if workdir:
        base = workdir if os.path.isabs(workdir) else os.path.join(base, workdir)

    files = []  # [종류, 경로, 추가된 줄, 삭제된 줄]
    for line in str(patch).splitlines():
        m = PATCH_HEADER.match(line)
        if m:
            files.append([m.group(1), m.group(2), [], []])
        elif files and not line.startswith("***") and not line.startswith("@@"):
            if line.startswith("+"):
                files[-1][2].append(line[1:])
            elif line.startswith("-"):
                files[-1][3].append(line[1:])

    out = []
    for kind, path, added, removed in files:
        full = os.path.normpath(path if os.path.isabs(path) else os.path.join(base, path))
        if kind == "Add File":
            tool, t_in = "Write", {"file_path": full, "content": "\n".join(added)}
        else:
            tool, t_in = "Edit", {"file_path": full, "old_string": "\n".join(removed), "new_string": "\n".join(added)}
        converted = dict(data)
        converted["tool_name"] = tool
        converted["tool_input"] = t_in
        out.append(converted)
    return out


def claude_inputs(event, data):
    if event == "UserPromptSubmit":
        return [(None, data)]
    tool = data.get("tool_name") or ""
    if tool in SHELL_TOOLS:
        command = (data.get("tool_input") or {}).get("command")
        if isinstance(command, list):
            command = " ".join(shlex.quote(str(c)) for c in command)
        converted = dict(data)
        converted["tool_name"] = "Bash"
        converted["tool_input"] = dict(data.get("tool_input") or {}, command=command or "")
        return [("Bash", converted)]
    if tool == "apply_patch":
        return [(d["tool_name"], d) for d in patch_inputs(data)]
    return []


def registered(event, tool):
    """settings.json 에 등록된 훅 명령을 순서대로 돌려준다."""
    with open(SETTINGS, encoding="utf-8") as f:
        groups = (json.load(f).get("hooks") or {}).get(event) or []
    for group in groups:
        matcher = group.get("matcher")
        if tool is not None and matcher not in (None, "", "*") and not re.fullmatch(matcher, tool):
            continue
        for hook in group.get("hooks") or []:
            if hook.get("type", "command") == "command" and hook.get("command"):
                yield hook["command"], hook.get("timeout") or 600


def decision_of(stdout):
    try:
        out = json.loads(stdout)
    except ValueError:
        return "", ""
    if not isinstance(out, dict):
        return "", ""
    specific = out.get("hookSpecificOutput") or {}
    decision = specific.get("permissionDecision") or ""
    reason = specific.get("permissionDecisionReason") or out.get("reason") or ""
    if not decision and out.get("decision") == "block":
        decision = "deny"
    return decision, reason


def rules_prompt(command):
    """명령이 .codex/rules 의 prompt 규칙으로 잡히는 단독 명령인지 확인한다."""
    rules = sorted(glob.glob(os.path.join(RULES_DIR, "*.rules")))
    if not rules or not shutil.which("codex"):
        return False
    if re.search(r"[;&|<>`$(){}\n\\]", command):
        return False
    try:
        argv = shlex.split(command)
    except ValueError:
        return False
    if not argv:
        return False
    args = ["codex", "execpolicy", "check"]
    for path in rules:
        args += ["--rules", path]
    try:
        res = subprocess.run(args + ["--"] + argv, capture_output=True, text=True, timeout=30)
        return json.loads(res.stdout).get("decision") == "prompt"
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return False


def deny(event, reason):
    if event == "PreToolUse":
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason}},
            ensure_ascii=False))
        sys.stderr.write(reason.rstrip("\n") + "\n")
        sys.exit(0)
    sys.stderr.write(reason.rstrip("\n") + "\n")
    sys.exit(2)


def main():
    event = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        data = json.load(sys.stdin)
    except ValueError:
        sys.stderr.write("[johny-dev] Codex 훅 입력을 해석하지 못했습니다\n")
        sys.exit(1)
    event = event or data.get("hook_event_name") or ""
    env = dict(os.environ, CLAUDE_PROJECT_DIR=ROOT)

    ask = None
    for tool, converted in claude_inputs(event, data):
        payload = json.dumps(dict(converted, hook_event_name=event), ensure_ascii=False)
        for command, timeout in registered(event, tool):
            try:
                res = subprocess.run(["bash", "-c", command], input=payload, capture_output=True, text=True,
                                     env=env, cwd=data.get("cwd") or None, timeout=timeout)
            except (OSError, subprocess.TimeoutExpired) as e:
                sys.stderr.write(f"[johny-dev] 훅 실행 오류: {command}: {e}\n")
                continue
            if res.returncode == 2:
                deny(event, res.stderr or f"훅이 차단했습니다: {command}")
            if res.stderr:
                sys.stderr.write(res.stderr)
            if res.returncode != 0:
                continue
            decision, reason = decision_of(res.stdout)
            if decision == "deny":
                deny(event, reason or f"훅이 차단했습니다: {command}")
            if decision == "ask" and ask is None:
                ask = (tool, converted, reason)

    if ask:
        tool, converted, reason = ask
        command = ((converted.get("tool_input") or {}).get("command") or "").strip()
        if tool == "Bash" and rules_prompt(command):
            sys.exit(0)  # Codex 가 .codex/rules 의 prompt 로 확인 창을 띄운다
        deny(event, f"[확인 필요] {reason}\n"
                    "Codex 훅은 확인 창을 띄울 수 없어 막았습니다. 확인이 필요한 명령은 .codex/rules/*.rules 에 "
                    "등록된 형태 그대로, 다른 명령과 이어 붙이지 말고 단독으로 실행하세요(예: 저장소 최상위에서 "
                    "'bash .ai-agent-common/skills/rule-sync/approve.sh').")
    sys.exit(0)


if __name__ == "__main__":
    main()
