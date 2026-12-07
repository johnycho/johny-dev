#!/usr/bin/env python3
"""피드백 원장(ledger): 사용자 메시지를 빠짐없이 기록하고, 모든 메시지에 처리 결과가 붙어야 커밋을 허용한다.

  log                 UserPromptSubmit hook 전용. 사용자 메시지를 원장에 추가한다(커밋, 푸시 명령은 자동 처리).
  pending             처리 결과가 없는 메시지를 원문 그대로 보여 준다.
  status              기록, 처리 건수와 마지막 기록(훅이 동작하는지 확인용)
  resolve <id> <처리> [--note 설명] [--test 문장 [--expect 항목]]... [--where 파일 --grep 문자열]...
                      메시지에 처리 결과를 붙인다. 처리 종류와 필수 근거:
                        피드백아님  --note
                        단어        --test(스캐너가 잡아야 하는 문장, 회귀 테스트로 쌓인다)
                        문장, 그림구성, 작업방식  --where/--grep(반영한 파일과 그 안에 있어야 할 문자열)
  table               승인 대기 중인 처리 결과 대응표(사용자 검토용)
  check               커밋 가능 여부. 미처리, 미승인, 승인 뒤 파일 변경, 회귀 테스트 실패, 반영 위치 누락이면 실패
  approve             사용자 전용(approve.sh로 실행). check 항목을 확인하고 대응표를 보여 준 뒤 승인 도장을 찍는다.
  approve-by-message  Claude가 사용자의 승인 메시지를 근거로 실행한다. 원장의 마지막 사용자 메시지가 승인 명령이고,
                      그 메시지 이후 파일과 처리 결과가 바뀌지 않았을 때만 승인한다(메시지 하나당 한 번).

원장(.claude/feedback/)과 승인 도장(.claude/.rule-sync-stamp)은 로컬 전용이다. 회귀 테스트는 저장소에 남는다.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
FB = os.path.join(ROOT, ".claude", "feedback")
LEDGER = os.path.join(FB, "ledger.jsonl")
RESOLUTIONS = os.path.join(FB, "resolutions.jsonl")
STAMP = os.path.join(ROOT, ".claude", ".rule-sync-stamp")
REG = os.path.join(ROOT, ".claude", "skills", "blog-polishing", "regression.tsv")
SCAN = os.path.join(ROOT, ".claude", "skills", "blog-polishing", "scan-polishing.py")
TREE = os.path.join(ROOT, ".claude", "hooks", "worktree_state.py")

KINDS = {"피드백아님", "단어", "문장", "그림구성", "작업방식"}
# 판단이 필요 없는 작업 명령은 기록 즉시 처리한다(승인 대상 아님). 공백, 문장부호를 지운 뒤 비교.
COMMANDS = {"커밋", "커밋해", "커밋해줘", "푸시", "푸시해", "푸시해줘", "커밋푸시", "커밋푸시해", "커밋푸시해줘",
            "커밋하고푸시해", "커밋하고푸시해줘", "커밋후푸시해", "커밋후푸시해줘",
            "승인하고커밋해", "승인하고커밋해줘", "승인후커밋해", "승인했어커밋해", "승인했으니커밋해",
            "승인", "승인해", "승인했어", "승인함"}
# 사용자가 대응표를 보고 보내는 승인 메시지. 기록할 때 작업 트리와 승인 대기 처리 결과의 해시를 함께 남긴다.
APPROVALS = {"승인", "승인해", "승인해줘", "승인할게", "승인합니다", "승인했어", "승인함"}


def now():
    return datetime.now().isoformat(timespec="seconds")


def read_jsonl(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fp:
        return [json.loads(l) for l in fp if l.strip()]


def append_jsonl(path, rec):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "a", encoding="utf-8") as fp:
        fp.write(json.dumps(rec, ensure_ascii=False) + "\n")


def entries():
    return read_jsonl(LEDGER)


def resolutions():
    """id별 마지막 처리 결과(다시 처리하면 덮어쓴다)."""
    out = {}
    for r in read_jsonl(RESOLUTIONS):
        out[r["id"]] = r
    return out


def res_hash(r):
    body = {k: v for k, v in r.items() if k != "ts"}
    return hashlib.sha1(json.dumps(body, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]


def tree_hash():
    return subprocess.run([sys.executable, TREE], capture_output=True, text=True).stdout.strip()


def load_stamp():
    try:
        with open(STAMP, encoding="utf-8") as fp:
            s = json.load(fp)
        return s if isinstance(s, dict) else None
    except (OSError, ValueError):
        return None


def short(text, n=70):
    t = " ".join(text.split())
    return t if len(t) <= n else t[:n] + "…"


# ---------- log ----------
def cmd_log(_argv):
    try:
        data = json.load(sys.stdin)
    except ValueError:
        return 0
    prompt = (data.get("prompt") or "").strip()
    if not prompt:
        return 0
    eid = f"F{len(entries()) + 1:04d}"
    rec = {"id": eid, "ts": now(), "session": data.get("session_id", ""), "prompt": prompt}
    norm = re.sub(r"[\s.!?~,]", "", prompt)
    if norm in APPROVALS:
        rec["tree"] = tree_hash()
        rec["pending_res"] = pending_res_hash(load_stamp())
    append_jsonl(LEDGER, rec)
    if norm in COMMANDS or norm in APPROVALS:
        append_jsonl(RESOLUTIONS, {"id": eid, "kind": "작업명령", "note": "커밋, 푸시 명령(자동 처리)", "auto": True, "ts": now()})
    return 0


# ---------- pending ----------
def pending_list():
    res = resolutions()
    return [e for e in entries() if e["id"] not in res]


def cmd_pending(_argv):
    p = pending_list()
    if not p:
        print("미처리 메시지 없음")
        return 0
    for e in p:
        print(f"=== {e['id']} ({e['ts']})\n{e['prompt']}\n")
    print(f"미처리 {len(p)}건. 각각 feedback.py resolve <id> <처리> ... 로 처리 결과를 붙인다.")
    return 1


# ---------- resolve ----------
def cmd_resolve(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    eid, kind, rest = argv[0], argv[1], argv[2:]
    if eid not in {e["id"] for e in entries()}:
        print(f"원장에 없는 id: {eid}")
        return 2
    if kind not in KINDS:
        print(f"처리 종류는 {', '.join(sorted(KINDS))} 중 하나")
        return 2
    note, tests, where = "", [], []
    i = 0
    while i < len(rest):
        opt = rest[i]
        val = rest[i + 1] if i + 1 < len(rest) else None
        if val is None:
            print(f"{opt} 값 없음")
            return 2
        if opt == "--note":
            note = val
        elif opt == "--test":
            tests.append({"sentence": " ".join(val.split()), "expect": ""})
        elif opt == "--expect":
            if not tests:
                print("--expect는 --test 뒤에 쓴다")
                return 2
            tests[-1]["expect"] = val
        elif opt == "--where":
            where.append({"file": val, "grep": ""})
        elif opt == "--grep":
            if not where:
                print("--grep은 --where 뒤에 쓴다")
                return 2
            where[-1]["grep"] = val
        else:
            print(f"알 수 없는 옵션: {opt}")
            return 2
        i += 2
    if kind == "피드백아님" and not note:
        print("피드백아님은 --note(판단 이유)가 필요하다")
        return 2
    if kind == "단어" and not tests:
        print("단어는 --test(스캐너가 잡아야 하는 문장)가 하나 이상 필요하다")
        return 2
    if kind in {"문장", "그림구성", "작업방식"} and not where:
        print(f"{kind}은(는) --where 파일 --grep 문자열(반영 위치)이 하나 이상 필요하다")
        return 2
    for w in where:
        if not w["grep"]:
            print(f"--where {w['file']} 에 --grep이 없다")
            return 2
    rec = {"id": eid, "kind": kind, "note": note, "tests": tests, "where": where, "auto": False, "ts": now()}
    fails = check_where([rec]) + run_tests([dict(t, id=eid) for t in tests])
    if fails:
        print("처리 결과를 기록하지 않았다:")
        for f in fails:
            print("  - " + f)
        return 1
    append_jsonl(RESOLUTIONS, rec)
    if tests:
        add_regression(eid, tests)
    print(f"{eid} → {kind} 기록")
    return 0


# ---------- 회귀 테스트, 반영 위치 ----------
def load_regression():
    rows = []
    if os.path.exists(REG):
        with open(REG, encoding="utf-8") as fp:
            for ln in fp:
                if ln.strip() and not ln.startswith("#"):
                    c = ln.rstrip("\n").split("\t")
                    if len(c) >= 3:
                        rows.append({"id": c[0], "expect": c[1], "sentence": c[2]})
    return rows


def add_regression(eid, tests):
    have = {(r["expect"], r["sentence"]) for r in load_regression()}
    new = not os.path.exists(REG)
    with open(REG, "a", encoding="utf-8") as fp:
        if new:
            fp.write("# 피드백 회귀 테스트: id<TAB>기대 항목(비우면 아무 지적)<TAB>문장. 스캐너가 모두 잡아야 커밋된다.\n")
        for t in tests:
            if (t["expect"], t["sentence"]) not in have:
                fp.write(f"{eid}\t{t['expect']}\t{t['sentence']}\n")


HIT = re.compile(r"^\s+\[[^\]]+\] (\d+): \[(.+?)\]")


def run_tests(rows):
    """각 문장을 한 줄씩 임시 글에 넣고 스캐너를 돌려, 줄마다 기대한 지적이 나오는지 본다."""
    if not rows:
        return []
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "regression.mdx")
        lines = {}
        with open(path, "w", encoding="utf-8") as fp:
            for k, r in enumerate(rows):
                n = 2 * k + 1
                lines[n] = r
                fp.write(r["sentence"] + "\n\n")
        out = subprocess.run([sys.executable, SCAN, path], capture_output=True, text=True).stdout
    hits = {}
    for ln in out.splitlines():
        m = HIT.match(ln)
        if m:
            hits.setdefault(int(m.group(1)), []).append(m.group(2))
    fails = []
    for n, r in lines.items():
        got = hits.get(n, [])
        ok = any(r["expect"] in g for g in got) if r["expect"] else bool(got)
        if not ok:
            want = f"[{r['expect']}]" if r["expect"] else "지적"
            fails.append(f"회귀 테스트 실패({r['id']}): 스캐너가 {want}을 잡지 못함 — {short(r['sentence'])}")
    return fails


def check_where(recs):
    fails = []
    for r in recs:
        for w in r.get("where", []):
            p = os.path.join(ROOT, w["file"])
            if not os.path.exists(p):
                fails.append(f"반영 위치 없음({r['id']}): {w['file']}")
            elif w["grep"] not in open(p, encoding="utf-8").read():
                fails.append(f"반영 내용 없음({r['id']}): {w['file']} 에 '{short(w['grep'], 40)}' 없음")
    return fails


# ---------- table ----------
def unapproved(stamp):
    approved = (stamp or {}).get("approved", {})
    return [r for r in resolutions().values() if not r.get("auto") and approved.get(r["id"]) != res_hash(r)]


def pending_res_hash(stamp):
    """승인 대기 중인 처리 결과 전체의 해시. 승인 메시지 이후 처리 결과가 바뀌었는지 비교한다."""
    body = sorted((r["id"], res_hash(r)) for r in unapproved(stamp))
    return hashlib.sha1(json.dumps(body, ensure_ascii=False).encode()).hexdigest()[:16]


def render_table(recs):
    prompts = {e["id"]: e["prompt"] for e in entries()}
    print("| id | 메시지 | 처리 | 근거 |")
    print("|---|---|---|---|")
    for r in sorted(recs, key=lambda r: r["id"]):
        basis = [f"시험: {short(t['sentence'], 40)}" + (f" → [{t['expect']}]" if t["expect"] else "") for t in r.get("tests", [])]
        basis += [f"{w['file']}: '{short(w['grep'], 30)}'" for w in r.get("where", [])]
        if r.get("note"):
            basis.insert(0, r["note"])
        msg = short(prompts.get(r["id"], ""), 60).replace("|", "\\|")
        print(f"| {r['id']} | {msg} | {r['kind']} | {'<br>'.join(basis).replace('|', '\\|')} |")


def cmd_table(_argv):
    recs = unapproved(load_stamp())
    p = pending_list()
    if p:
        print(f"미처리 {len(p)}건: {', '.join(e['id'] for e in p)} (먼저 resolve)")
    if not recs:
        print("승인 대기 중인 처리 결과 없음")
        return 0
    render_table(recs)
    return 0


# ---------- check / approve ----------
def common_fails():
    fails = [f"미처리 메시지 {e['id']}: {short(e['prompt'], 50)}" for e in pending_list()]
    fails += run_tests(load_regression())
    fails += check_where(list(resolutions().values()))
    return fails


def cmd_check(_argv):
    fails = common_fails()
    stamp = load_stamp()
    if not stamp:
        fails.append("승인 도장 없음: 사용자의 '승인' 메시지 뒤 approve-by-message를 실행하거나 사용자가 approve.sh를 실행해야 한다")
    else:
        for r in unapproved(stamp):
            fails.append(f"미승인 처리 결과 {r['id']} ({r['kind']})")
        if stamp.get("tree") != tree_hash():
            fails.append("승인 뒤 파일이 바뀜: 바뀐 내용을 보여 주고 다시 승인받아야 한다")
    if fails:
        for f in fails:
            print("  - " + f)
        return 1
    print("rule-sync 확인 완료: 모든 메시지 처리, 회귀 테스트 통과, 승인 도장 일치")
    return 0


def cmd_approve(_argv, by=None):
    fails = common_fails()
    if fails:
        print("승인할 수 없다(먼저 해결):")
        for f in fails:
            print("  - " + f)
        return 1
    stamp = load_stamp() or {}
    recs = unapproved(stamp)
    if recs:
        print("이번에 승인하는 처리 결과:\n")
        render_table(recs)
        print()
    approved = {r["id"]: res_hash(r) for r in resolutions().values() if not r.get("auto")}
    with open(STAMP, "w", encoding="utf-8") as fp:
        json.dump({"tree": tree_hash(), "approved": approved, "at": now(), "by": by}, fp, ensure_ascii=False)
    print(f"승인 완료({len(recs)}건 신규). 이 뒤에 파일을 고치면 다시 승인해야 한다.")
    return 0


def cmd_approve_by_message(_argv):
    es = entries()
    last = es[-1] if es else None
    stamp = load_stamp()
    fails = []
    if not last or re.sub(r"[\s.!?~,]", "", last["prompt"]) not in APPROVALS:
        fails.append(f"마지막 사용자 메시지가 승인 명령({', '.join(sorted(APPROVALS))})이 아니다")
    else:
        if (stamp or {}).get("by") == last["id"]:
            fails.append(f"{last['id']} 승인 메시지는 이미 사용했다. 다시 승인을 요청한다")
        if last.get("tree") != tree_hash():
            fails.append(f"{last['id']} 승인 메시지 이후 파일이 바뀌었다. 바뀐 내용을 보여 주고 다시 승인을 요청한다")
        if last.get("pending_res") != pending_res_hash(stamp):
            fails.append(f"{last['id']} 승인 메시지 이후 처리 결과가 바뀌었다. 대응표를 다시 보여 주고 승인을 요청한다")
    if fails:
        print("메시지로 승인할 수 없다:")
        for f in fails:
            print("  - " + f)
        return 1
    print(f"근거: {last['id']} ({last['ts']}) 사용자 메시지 '{last['prompt']}'")
    return cmd_approve([], by=last["id"])


def cmd_status(_argv):
    es, res = entries(), resolutions()
    auto = sum(1 for r in res.values() if r.get("auto"))
    last = es[-1] if es else None
    print(f"기록 {len(es)}건(자동 처리 {auto}, 처리 {len(res) - auto}, 미처리 {len(pending_list())})")
    if last:
        print(f"마지막 기록: {last['id']} {last['ts']} — {short(last['prompt'], 40)}")
    return 0


CMDS = {"log": cmd_log, "pending": cmd_pending, "status": cmd_status, "resolve": cmd_resolve, "table": cmd_table,
        "check": cmd_check, "approve": cmd_approve,
        "approve-by-message": cmd_approve_by_message}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in CMDS:
        print(__doc__)
        sys.exit(2)
    sys.exit(CMDS[sys.argv[1]](sys.argv[2:]))
