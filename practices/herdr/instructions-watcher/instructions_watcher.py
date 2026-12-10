#!/usr/bin/env python3
"""Wake an agent session through Herdr when an instructions file gains a new open entry.

Each entry number causes one wake line, ever. The line carries no content; the
instructions file stays the only source of instructions.

Entry format in the instructions file:

    ## Entry 3

    - state: open

An entry runs from its "## Entry <n>" heading to the next one. Its state is the
value of its "- state:" line.

Settings come from arguments or environment variables (WATCHER_*). The script
holds no client name, path or session name.
"""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

ENTRY_RE = re.compile(r"^##\s+Entry\s+(\d+)\s*$")
STATE_RE = re.compile(r"^\s*-\s*state:\s*(\S+)", re.IGNORECASE)


def open_entries(text: str) -> set[int]:
    """Numbers of entries whose state is open."""
    found: set[int] = set()
    current: Optional[int] = None
    state: Optional[str] = None

    def close() -> None:
        if current is not None and state == "open":
            found.add(current)

    for line in text.splitlines():
        m = ENTRY_RE.match(line)
        if m:
            close()
            current, state = int(m.group(1)), None
            continue
        if current is not None and state is None:
            s = STATE_RE.match(line)
            if s:
                state = s.group(1).strip().lower()
    close()
    return found


def agent_working(progress_text: Optional[str]) -> bool:
    """True when the progress file's front matter says agent_status: working.

    A missing file, or one without front matter, counts as not working.
    """
    if not progress_text:
        return False
    lines = progress_text.splitlines()
    if not lines or lines[0].strip() != "---":
        return False
    for line in lines[1:]:
        if line.strip() == "---":
            break
        m = re.match(r"^agent_status:\s*(.*?)\s*$", line)
        if m:
            return m.group(1).strip("'\"").lower() == "working"
    return False


def load_notified(state_file: Path) -> set[int]:
    try:
        data = json.loads(state_file.read_text())
        return {int(n) for n in data.get("notified", [])}
    except FileNotFoundError:
        return set()


def save_notified(state_file: Path, numbers: set[int]) -> None:
    state_file.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=state_file.parent, prefix=".state-")
    with os.fdopen(fd, "w") as f:
        json.dump({"notified": sorted(numbers)}, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, state_file)


@dataclass
class Settings:
    instructions: Path
    progress: Path
    state_dir: Path
    target: str
    wake_line: str
    find_cmd: Optional[str] = None
    hc: str = "hc"
    poll: float = 5.0
    settle: float = 5.0
    retry: float = 60.0
    dry_run: bool = False


@dataclass
class Watcher:
    s: Settings
    log: Callable[[str], None]
    run: Callable[..., subprocess.CompletedProcess] = subprocess.run
    clock: Callable[[], float] = time.time
    notified: set[int] = field(default_factory=set)
    next_try: float = 0.0
    last_logged: Optional[tuple] = None
    unsaved: bool = False

    @property
    def state_file(self) -> Path:
        return self.s.state_dir / "notified.json"

    def start(self) -> None:
        self.notified = load_notified(self.state_file)

    def _read(self, path: Path) -> Optional[str]:
        try:
            return path.read_text()
        except FileNotFoundError:
            return None

    def _resolve_target(self) -> Optional[str]:
        if not self.s.find_cmd:
            return self.s.target
        r = self.run([self.s.find_cmd, self.s.target], capture_output=True, text=True)
        lines = [l for l in (r.stdout or "").splitlines() if l.strip()]
        if r.returncode != 0 or len(lines) != 1:
            self.log(f"target: lookup of {self.s.target!r} gave exit {r.returncode} and {len(lines)} match(es); retry later")
            return None
        return lines[0].split("\t")[0]

    def _save(self) -> None:
        """Write the sent entries. A failed write is kept and tried again on the next check."""
        try:
            save_notified(self.state_file, self.notified)
            self.unsaved = False
        except OSError as e:
            self.unsaved = True
            self.log(f"state: could not save {self.state_file} ({e}); retry on the next check")

    def _settled_text(self, now: float) -> Optional[str]:
        """The instructions file's text, once it has been unchanged for the settle time.

        A file that changes while it is read is read again on a later check.
        """
        try:
            before = self.s.instructions.stat()
        except FileNotFoundError:
            return None
        if now - before.st_mtime < self.s.settle:
            return None
        text = self._read(self.s.instructions)
        try:
            after = self.s.instructions.stat()
        except FileNotFoundError:
            return None
        if (after.st_mtime_ns, after.st_size) != (before.st_mtime_ns, before.st_size):
            return None
        return text

    def check(self) -> int:
        """One check. Returns the number of sends made (0 or 1)."""
        now = self.clock()
        if self.unsaved:
            self._save()
        text = self._settled_text(now)
        if text is None:
            return 0
        found = open_entries(text)
        if not found:
            return 0
        new = found - self.notified
        decision_key = (tuple(sorted(found)), tuple(sorted(self.notified & found)))

        def log_once(outcome: str) -> None:
            key = decision_key + (outcome,)
            if key != self.last_logged:
                self.log(f"open={sorted(found)} notified={sorted(self.notified & found)} new={sorted(new)} -> {outcome}")
                self.last_logged = key

        if not new:
            log_once("no send")
            return 0
        if now < self.next_try:
            return 0
        if agent_working(self._read(self.s.progress)):
            log_once("held, agent_status is working")
            self.next_try = now + self.s.retry
            return 0
        if self.s.dry_run:
            log_once(f"dry run, would send to {self.s.target}: {self.s.wake_line}")
            return 0
        address = self._resolve_target()
        if address is None:
            self.next_try = now + self.s.retry
            return 0
        # The lookup takes time, so the agent may have started working meanwhile.
        if self.s.find_cmd and agent_working(self._read(self.s.progress)):
            log_once("held, agent_status is working")
            self.next_try = now + self.s.retry
            return 0
        r = self.run([self.s.hc, "send", "--json", address, self.s.wake_line], capture_output=True, text=True)
        if r.returncode != 0:
            err = (r.stderr or r.stdout or "").strip().splitlines()[-1:] or [""]
            log_once(f"send to {address} failed (exit {r.returncode}: {err[0]}); retry in {int(self.s.retry)} s")
            self.next_try = now + self.s.retry
            self.last_logged = None
            return 0
        self.notified |= new
        self._save()
        log_once(f"sent to {address}")
        return 1


def parse_args(argv: list[str]) -> Settings:
    env = os.environ.get
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--instructions", default=env("WATCHER_INSTRUCTIONS"), required=env("WATCHER_INSTRUCTIONS") is None)
    p.add_argument("--progress", default=env("WATCHER_PROGRESS"), required=env("WATCHER_PROGRESS") is None)
    p.add_argument("--target", default=env("WATCHER_TARGET"), required=env("WATCHER_TARGET") is None,
                   help="Herdr address, or a session name when --find is given")
    p.add_argument("--find", default=env("WATCHER_FIND"),
                   help="command that takes the name and prints '<address>\\t<status>', one line per match")
    p.add_argument("--wake-line", default=env("WATCHER_WAKE_LINE"), required=env("WATCHER_WAKE_LINE") is None)
    p.add_argument("--state-dir", default=env("WATCHER_STATE_DIR", str(Path.home() / ".local/state/instructions-watcher")))
    p.add_argument("--hc", default=env("WATCHER_HC", "hc"))
    p.add_argument("--poll", type=float, default=float(env("WATCHER_POLL", "5")))
    p.add_argument("--settle", type=float, default=float(env("WATCHER_SETTLE", "5")))
    p.add_argument("--retry", type=float, default=float(env("WATCHER_RETRY", "60")))
    p.add_argument("--dry-run", action="store_true", default=env("WATCHER_DRY_RUN") == "1")
    p.add_argument("--once", action="store_true", help="run one check and exit")
    a = p.parse_args(argv)
    s = Settings(
        instructions=Path(a.instructions).expanduser(), progress=Path(a.progress).expanduser(),
        state_dir=Path(a.state_dir).expanduser(), target=a.target, wake_line=a.wake_line,
        find_cmd=a.find, hc=a.hc, poll=a.poll, settle=a.settle, retry=a.retry, dry_run=a.dry_run,
    )
    s.once = a.once  # type: ignore[attr-defined]
    return s


def main(argv: list[str]) -> int:
    s = parse_args(argv)

    def log(msg: str) -> None:
        print(f"{time.strftime('%Y-%m-%dT%H:%M:%S')} {msg}", flush=True)

    s.state_dir.mkdir(parents=True, exist_ok=True)
    lock = open(s.state_dir / "watcher.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        log("another watcher holds the lock; exiting")
        return 0
    w = Watcher(s, log)
    w.start()
    log(f"start: target={s.target} dry_run={s.dry_run} notified={sorted(w.notified)}")
    while True:
        try:
            w.check()
        except Exception as e:  # keep running; log and retry
            log(f"error: {e!r}")
        if getattr(s, "once", False):
            return 0
        time.sleep(s.poll)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
