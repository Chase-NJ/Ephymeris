"""The parent watch (`ARCHITECTURE.md#process-lifecycle`): stdin closing ends
the sidecar, and an exit for any other reason, with stdin still held open, is
clean.

Each case runs the server in a child process with stdin piped, as the shell
spawns it, because what is under test is how that process exits.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

CHILD = Path(__file__).parent / "_parent_watch_child.py"

#: Generous: either case exits in well under a second when it works.
EXIT_S = 20


def _run(tmp_path: Path, *args: str, close_stdin_after_handshake: bool) -> tuple[int, str]:
    """Run the child; return its exit code and its stderr."""
    log = tmp_path / "stderr.log"
    with log.open("wb") as stderr:
        child = subprocess.Popen(
            [sys.executable, str(CHILD), *args],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=stderr,
        )
        try:
            assert child.stdout is not None and child.stdin is not None
            assert child.stdout.readline().startswith(b"EPHYMERIS_WS_PORT=")
            if close_stdin_after_handshake:
                child.stdin.close()
            code = child.wait(timeout=EXIT_S)
        finally:
            if child.poll() is None:
                child.kill()
                child.wait()
            if child.stdin is not None and not child.stdin.closed:
                child.stdin.close()
            if child.stdout is not None:
                child.stdout.close()
    return code, log.read_text(encoding="utf-8", errors="replace")


def test_an_exit_with_stdin_still_open_is_clean(tmp_path: Path) -> None:
    """SIGTERM, Ctrl+C, or a shell that sends SIGTERM as it closes stdin: the
    interpreter exits while the watch is parked in its read. A watch reading
    through `sys.stdin.buffer` holds that buffer's lock there, and the exit,
    closing `sys.stdin`, aborted on it (SIGABRT: "Python quit unexpectedly")."""
    code, stderr = _run(tmp_path, "--shut-down-first", close_stdin_after_handshake=False)

    assert "Fatal Python error" not in stderr
    assert code == 0, stderr


def test_stdin_closing_shuts_the_sidecar_down(tmp_path: Path) -> None:
    code, stderr = _run(tmp_path, close_stdin_after_handshake=True)

    assert code == 0, stderr
    assert "stdin closed; parent process is gone" in stderr
