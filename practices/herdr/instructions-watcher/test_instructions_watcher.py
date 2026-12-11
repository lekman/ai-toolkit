import os
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

import instructions_watcher as iw


def entry(n, state):
    return f"## Entry {n}\n\n- date: 2026-12-10\n- authority: operator\n- answers: x\n- state: {state}\n\nDo the thing.\n\n"


class StubHc:
    def __init__(self, fail_first=0):
        self.calls = []
        self.fail_first = fail_first

    def __call__(self, cmd, **kw):
        self.calls.append(cmd)
        if len(self.calls) <= self.fail_first:
            return subprocess.CompletedProcess(cmd, 1, "", "session not found")
        return subprocess.CompletedProcess(cmd, 0, '{"started":true}', "")


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.ins = self.tmp / "Instructions.md"
        self.prog = self.tmp / "Progress.md"
        self.now = time.time()
        self.hc = StubHc()
        self.logs = []
        self.w = self.make()

    def make(self, hc=None, delay=0):
        if hc is not None:
            self.hc = hc
        s = iw.Settings(self.ins, self.tmp / "state", "server/t2", "WAKE", retry=60, settle=5, delay=delay)
        w = iw.Watcher(s, self.logs.append, run=self.hc, clock=lambda: self.now)
        w.start()
        return w

    def write(self, path, text):
        path.write_text(text)
        os.utime(path, (self.now - 10, self.now - 10))  # stable for 10 s

    def sends(self):
        return [c for c in self.hc.calls if c[1] == "send"]


class ParserTests(unittest.TestCase):
    def test_open_entries(self):
        text = "# Instructions\n\n" + entry(1, "done") + entry(2, "open") + entry(3, "acknowledged") + entry(4, "Open")
        self.assertEqual(iw.open_entries(text), {2, 4})

    def test_state_only_from_own_entry(self):
        text = "## Entry 1\n\nno state line\n\n## Entry 2\n\n- state: open\n"
        self.assertEqual(iw.open_entries(text), {2})


class CaseTests(Base):
    def test_new_open_entry_sends_once(self):
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.now += 5
        self.w.check()
        self.assertEqual(len(self.sends()), 1)
        self.assertEqual(self.sends()[0], ["hc", "send", "--json", "server/t2", "WAKE"])

    def test_resave_without_change(self):
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.assertEqual(len(self.sends()), 1)  # 0 sends from the re-save

    def test_acknowledged_causes_no_send(self):
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.write(self.ins, entry(1, "acknowledged"))
        self.w.check()
        self.assertEqual(len(self.sends()), 1)  # 0 sends from the acknowledgement

    def test_two_new_entries_one_send(self):
        self.write(self.ins, entry(1, "open") + entry(2, "open"))
        self.w.check()
        self.assertEqual(len(self.sends()), 1)
        self.assertEqual(iw.load_notified(self.w.state_file), {1, 2})

    def test_restart_with_notified_entry_open(self):
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        before = len(self.sends())
        self.w = self.make()  # restart: new watcher reads the state file
        self.w.check()
        self.assertEqual(len(self.sends()) - before, 0)

    def test_send_fails_then_succeeds(self):
        self.w = self.make(StubHc(fail_first=1))
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.assertEqual(iw.load_notified(self.w.state_file), set())  # nothing recorded
        self.now += 30
        self.w.check()  # inside the retry wait
        self.assertEqual(len(self.hc.calls), 1)
        self.now += 31
        self.w.check()
        self.assertEqual(len(self.hc.calls), 2)
        self.assertEqual(iw.load_notified(self.w.state_file), {1})
        self.now += 60
        self.w.check()
        self.assertEqual(len(self.hc.calls), 2)  # one successful send in all

    def test_working_status_does_not_hold(self):
        self.write(self.prog, "---\nagent_status: working\n---\n")
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.assertEqual(len(self.sends()), 1)

    def test_delay_before_send(self):
        self.w = self.make(delay=30)
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.assertEqual(len(self.sends()), 0)
        self.now += 29
        self.w.check()
        self.assertEqual(len(self.sends()), 0)
        self.now += 2
        self.w.check()
        self.now += 60
        self.w.check()
        self.assertEqual(len(self.sends()), 1)

    def test_entry_right_after_a_send_waits_the_delay(self):
        self.w = self.make(delay=30)
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.now += 31
        self.w.check()
        self.assertEqual(len(self.sends()), 1)
        self.write(self.ins, entry(1, "open") + entry(2, "open"))
        self.w.check()
        self.assertEqual(len(self.sends()), 1)
        self.now += 31
        self.w.check()
        self.assertEqual(len(self.sends()), 2)

    def test_unstable_file_waits(self):
        self.ins.write_text(entry(1, "open"))
        os.utime(self.ins, (self.now - 2, self.now - 2))
        self.w.check()
        self.assertEqual(len(self.sends()), 0)
        self.now += 4
        self.w.check()
        self.assertEqual(len(self.sends()), 1)

    def test_missing_instructions_file(self):
        self.assertEqual(self.w.check(), 0)
        self.assertEqual(self.hc.calls, [])

    def test_dry_run_sends_nothing(self):
        self.w.s.dry_run = True
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.assertEqual(self.hc.calls, [])
        self.assertTrue(any("dry run" in l for l in self.logs))
        self.assertEqual(iw.load_notified(self.w.state_file), set())

    def test_find_command_resolves_name(self):
        def run(cmd, **kw):
            self.hc.calls.append(cmd)
            if cmd[0] == "find":
                return subprocess.CompletedProcess(cmd, 0, "server/t2\tidle\n", "")
            return subprocess.CompletedProcess(cmd, 0, "", "")
        self.w.run = run
        self.w.s.find_cmd, self.w.s.target = "find", "Builder"
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.assertEqual(self.sends()[0][3], "server/t2")

    def test_find_two_matches_sends_nothing(self):
        def run(cmd, **kw):
            self.hc.calls.append(cmd)
            return subprocess.CompletedProcess(cmd, 0, "a/t1\tidle\nb/t2\tidle\n", "")
        self.w.run = run
        self.w.s.find_cmd, self.w.s.target = "find", "Builder"
        self.write(self.ins, entry(1, "open"))
        self.w.check()
        self.assertEqual(self.sends(), [])


class LockTest(unittest.TestCase):
    def test_second_instance_exits(self):
        tmp = Path(tempfile.mkdtemp())
        args = ["--instructions", str(tmp / "I.md"), "--target", "x",
                "--wake-line", "W", "--state-dir", str(tmp), "--hc", "/usr/bin/false", "--poll", "0.2"]
        here = Path(__file__).parent / "instructions_watcher.py"
        first = subprocess.Popen(["python3", str(here), *args], stdout=subprocess.PIPE, text=True)
        try:
            time.sleep(0.5)
            second = subprocess.run(["python3", str(here), *args], capture_output=True, text=True, timeout=5)
            self.assertEqual(second.returncode, 0)
            self.assertIn("another watcher", second.stdout)
        finally:
            first.terminate()
            first.wait()


if __name__ == "__main__":
    unittest.main()
