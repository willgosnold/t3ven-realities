#!/usr/bin/env python3
"""Moves every map source's citations to a newer commit, so each box keeps pointing at the same code.

Run from the repo root: python3 docs/map/src/repin.py <commit>. For each `{path, line, end_line}`
in a diagram source, and each `@source ... path=... lines=a:b` in an explainer, it follows the
file through renames and maps the cited lines through the diff from the pinned revision to
<commit>. A citation whose lines were all deleted, or whose file is gone, is printed and left
alone, so the build fails on it until a person re-cites it by hand. unproven.py computes its own
citations, so only its REVISION moves. The diagnosis review stays on the commit it reviewed.
"""
import difflib
import glob
import json
import re
import subprocess
import sys

STAYS = {"docs/map/src/diagnosis-review.archify.md"}


def git(*args: str) -> str:
    return subprocess.run(["git", *args], capture_output=True, text=True, check=True).stdout


def renames(old: str, new: str) -> dict[str, str]:
    out = {}
    for line in git("diff", "--name-status", "-M", old, new).splitlines():
        parts = line.split("\t")
        if parts[0].startswith("R"):
            out[parts[1]] = parts[2]
    return out


def lines_at(rev: str, path: str) -> list[str] | None:
    try:
        return git("show", f"{rev}:{path}").splitlines()
    except subprocess.CalledProcessError:
        return None


def line_map(a: list[str], b: list[str]) -> dict[int, int]:
    """1-based old line -> new line, for lines that survive unchanged."""
    m = {}
    for block in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(block.size):
            m[block.a + k + 1] = block.b + k + 1
    return m


def remap(source: dict, old: str, new: str, moved: dict[str, str], cache: dict) -> str | None:
    path = source["path"]
    target = moved.get(path, path)
    key = (path, target)
    if key not in cache:
        a, b = lines_at(old, path), lines_at(new, target)
        cache[key] = None if a is None or b is None else (line_map(a, b), len(b))
    if cache[key] is None:
        return f"{path}: not in both revisions"
    mapping, count = cache[key]
    start, end = source["line"], source.get("end_line", source["line"])
    kept = [mapping[i] for i in range(start, end + 1) if i in mapping]
    if not kept:
        return f"{path}:{start}-{end}: every cited line changed"
    source["path"] = target
    source["line"] = min(kept)
    if "end_line" in source:
        source["end_line"] = min(max(kept), count)
    return None


def walk(node, visit):
    if isinstance(node, dict):
        if isinstance(node.get("path"), str) and isinstance(node.get("line"), int):
            visit(node)
        for v in node.values():
            walk(v, visit)
    elif isinstance(node, list):
        for v in node:
            walk(v, visit)


def main() -> None:
    new = git("rev-parse", sys.argv[1]).strip()
    problems = []
    for file in sorted(glob.glob("docs/map/src/*.json")):
        doc = json.load(open(file))
        repo = doc.get("meta", {}).get("repository")
        if not repo or repo.get("revision") == new:
            continue
        old = repo["revision"]
        moved, cache = renames(old, new), {}

        def visit(source):
            problem = remap(source, old, new, moved, cache)
            if problem:
                problems.append(f"{file}: {problem}")

        walk(doc, visit)
        repo["revision"] = new
        open(file, "w").write(json.dumps(doc, indent=2, ensure_ascii=False) + "\n")
        print(f"{file}: {old[:7]} -> {new[:7]}")
    for file in sorted(glob.glob("docs/map/src/*.archify.md")):
        if file in STAYS:
            continue
        text = open(file).read()
        pinned = re.search(r"repo_revision=([0-9a-f]{40})", text)
        if not pinned or pinned.group(1) == new:
            continue
        old = pinned.group(1)
        moved, cache = renames(old, new), {}

        def cite(m: re.Match) -> str:
            source = {"path": m.group(2), "line": int(m.group(3)), "end_line": int(m.group(4))}
            problem = remap(source, old, new, moved, cache)
            if problem:
                problems.append(f"{file}: {problem}")
                return m.group(0)
            return f"{m.group(1)}path={source['path']} lines={source['line']}:{source['end_line']}"

        text = re.sub(r"^(@source .*?)path=(\S+) lines=(\d+):(\d+)", cite, text, flags=re.M)
        open(file, "w").write(text.replace(old, new))
        print(f"{file}: {old[:7]} -> {new[:7]}")
    gen = "docs/map/src/unproven.py"
    text = open(gen).read()
    open(gen, "w").write(re.sub(r'^REVISION = "[0-9a-f]{40}"', f'REVISION = "{new}"', text, flags=re.M))
    for p in problems:
        print("re-cite by hand:", p)
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
