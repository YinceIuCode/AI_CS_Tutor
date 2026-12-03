# OffByOne AI CS Tutor backend container.
#
# The code judge runs *inside* this container using bubblewrap (`bwrap`).  Each
# evaluation is isolated with fresh user/PID/network/IPC/UTS namespaces, a
# read-only root filesystem view, a private writable directory and per-process
# limits (1 CPU, 256 MB RAM by default).
#
# Build:
#   docker build -t offbyone-api ./api
#
# Run (unprivileged user namespaces must be available to the container):
#   docker run --rm -p 8000:8000 --env-file api/.env \
#     --security-opt seccomp=unconfined \
#     offbyone-api
#
# `--security-opt seccomp=unconfined` is required on hosts whose default Docker
# seccomp profile blocks `clone` with `CLONE_NEWUSER`.  Prefer a custom seccomp
# profile that only allows the namespaces bubblewrap needs.  The container must
# *not* be run with `--privileged`.

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    API_JUDGE_BACKEND=bubblewrap \
    API_JUDGE_TEMP_DIR=/app/runtime/judge \
    API_OCR_STORAGE_DIR=/app/runtime/ocr

# Judge toolchains + selective PDF OCR runtime.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        bubblewrap \
        gcc \
        g++ \
        libc6-dev \
        tesseract-ocr \
        tesseract-ocr-eng \
        util-linux \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml ./
COPY modules ./modules
COPY services ./services

# Install the project and its declared dependencies (judge, OCR, auth, AI).
RUN pip install --upgrade pip && pip install .

# Writable locations for the judge and the local OCR index fallback.
RUN useradd --create-home --uid 10001 app \
    && mkdir -p /app/runtime/judge /app/runtime/ocr \
    && chown -R app:app /app/runtime

USER app

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"

CMD ["uvicorn", "modules.api.__main__:app", "--host", "0.0.0.0", "--port", "8000"]
