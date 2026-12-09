"""Subprocess helper for the parent-watch tests (`test_parent_watch.py`).

Serves a `SidecarServer` with the parent watch on, as `__main__` does, logging
to stderr. With `--shut-down-first` it asks for shutdown once the watch has
long been parked in its read of stdin, so the interpreter exits with stdin
still held open: how SIGTERM or Ctrl+C ends the sidecar. Without it, it serves
until stdin closes.

Usage: python _parent_watch_child.py [--shut-down-first]
"""

import asyncio
import logging
import sys
from pathlib import Path

# Make the sidecar package importable when run as a bare script.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ephymeris_sidecar.server import SidecarServer  # noqa: E402

#: Far longer than the watch thread takes to reach its read.
SETTLE_S = 0.3


async def main(shut_down_first: bool) -> None:
    server = SidecarServer(host="127.0.0.1", port=0, token="test-token")
    server.watch_parent_via_stdin()
    if shut_down_first:
        await asyncio.sleep(SETTLE_S)
        server.request_shutdown()
    await server.run()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, stream=sys.stderr)
    asyncio.run(main("--shut-down-first" in sys.argv[1:]))
