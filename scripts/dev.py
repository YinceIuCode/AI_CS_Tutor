import msvcrt
import os
import subprocess
import threading
import time
from collections import deque
from pathlib import Path

from rich.console import Group
from rich.live import Live
from rich.panel import Panel
from rich.text import Text

ROOT = Path(__file__).resolve().parent.parent
LOG_DIR = ROOT / ".dev_logs"
LOG_DIR.mkdir(exist_ok=True)

DEFAULT_LINES = 5
EXPANDED_LINES = 30
expanded_idx = None  # None = cả 2 đều 5 dòng; 0 = mở rộng BACKEND; 1 = mở rộng FRONTEND

SERVICES = [
    {
        "name": "BACKEND (FastAPI :8000)",
        "cmd": r".venv\Scripts\python.exe -m uvicorn modules.api.__main__:app --reload --port 8000",
        "cwd": ROOT / "backend",
        "color": "cyan",
        "log_file": LOG_DIR / "backend.log",
        "logs": deque(maxlen=200),
        "proc": None,
    },
    {
        "name": "FRONTEND (Next.js :3000)",
        "cmd": "npm run dev",
        "cwd": ROOT / "frontend",
        "color": "magenta",
        "log_file": LOG_DIR / "frontend.log",
        "logs": deque(maxlen=200),
        "proc": None,
    },
]


def stream_logs(svc):
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    proc = subprocess.Popen(
        svc["cmd"],
        cwd=svc["cwd"],
        shell=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    svc["proc"] = proc
    with open(svc["log_file"], "w", encoding="utf-8", errors="replace") as f:
        for line in proc.stdout:
            clean = line.rstrip()
            svc["logs"].append(clean)
            f.write(line)
            f.flush()


def handle_keys():
    global expanded_idx
    while msvcrt.kbhit():
        ch = msvcrt.getwch()
        if ch == "1":
            expanded_idx = None if expanded_idx == 0 else 0
        elif ch == "2":
            expanded_idx = None if expanded_idx == 1 else 1
        elif ch == "0":
            expanded_idx = None


def render():
    panels = []
    for idx, svc in enumerate(SERVICES):
        proc = svc["proc"]
        if proc is None:
            status = "[yellow]STARTING[/]"
        elif proc.poll() is None:
            status = "[green]RUNNING[/]"
        else:
            status = f"[red]EXITED ({proc.returncode})[/]"

        max_lines = EXPANDED_LINES if expanded_idx == idx else DEFAULT_LINES
        lines = list(svc["logs"])[-max_lines:] or ["[dim]Đang chờ log...[/]"]
        while len(lines) < max_lines:
            lines.append("")

        body = Text("\n").join(Text.from_ansi(l) for l in lines)
        tag = " [dim](Đang mở rộng)[/]" if expanded_idx == idx else ""
        panels.append(
            Panel(
                body,
                title=f"[bold {svc['color']}]{svc['name']}[/] — {status}{tag}",
                title_align="left",
                border_style=svc["color"],
                padding=(0, 1),
            )
        )

    footer = Text.from_markup(
        "[dim]Phím tắt: [bold]1[/] Mở rộng API | [bold]2[/] Mở rộng WEB | "
        "[bold]0[/] Thu gọn | [bold]Ctrl+C[/] Tắt cả 2 | Full log: .dev_logs/[/]"
    )
    return Group(*panels, footer)


def stop_all():
    for svc in SERVICES:
        proc = svc["proc"]
        if proc and proc.poll() is None:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )


if __name__ == "__main__":
    for s in SERVICES:
        threading.Thread(target=stream_logs, args=(s,), daemon=True).start()

    try:
        with Live(render(), refresh_per_second=10, screen=False) as live:
            while True:
                handle_keys()
                live.update(render())
                time.sleep(0.1)
    except KeyboardInterrupt:
        stop_all()
        print("\nĐã tắt sạch cả API và WEB.")