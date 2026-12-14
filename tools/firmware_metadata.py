"""Embed the checked-out Git revision without modifying tracked source files."""
Import("env")
from pathlib import Path
import re
import subprocess

root = Path(env.subst("$PROJECT_DIR"))
build = Path(env.subst("$BUILD_DIR"))
build.mkdir(parents=True, exist_ok=True)

def git(*args):
    return subprocess.check_output(
        ["git", *args], cwd=str(root), stderr=subprocess.DEVNULL,
        text=True, timeout=10
    ).strip()

revision = "unknown"
try:
    candidate = git("rev-parse", "--short=12", "HEAD")
    if re.fullmatch(r"[0-9a-f]{12,40}", candidate):
        revision = candidate
        if git("status", "--porcelain", "--untracked-files=normal"):
            revision += "-dirty"
except (OSError, subprocess.SubprocessError):
    # Source archives without .git still build, but do not claim a revision.
    revision = "unknown"

header = build / "IotmGitBuild.h"
content = '#pragma once\n#define IOTM_GIT_REVISION "' + revision + '"\n'
if not header.exists() or header.read_text(encoding="utf-8") != content:
    header.write_text(content, encoding="utf-8")
env.Append(CPPPATH=[str(build)], CPPDEFINES=["IOTM_GIT_BUILD_METADATA"])
print("IoTManager Git revision: " + revision)
