# OffByOne AI CS Tutor backend container.
#
# - C/C++ Judge runs *inside* this container via bubblewrap (`bwrap`) + g++/gcc.
# - C++ GDB Visualizer invokes the sibling `offbyone-cpp-tracer` image via the
#   mounted host Docker socket (`/var/run/docker.sock`) using the Docker CLI.

FROM docker:27-cli AS docker-cli

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    API_JUDGE_BACKEND=bubblewrap \
    API_JUDGE_TEMP_DIR=/app/runtime/judge \
    API_OCR_STORAGE_DIR=/app/runtime/ocr

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        bubblewrap \
        gcc \
        g++ \
        libc6-dev \
        tesseract-ocr \
        tesseract-ocr-eng \
        tesseract-ocr-vie \
        util-linux \
    && rm -rf /var/lib/apt/lists/*

COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker

WORKDIR /app

COPY pyproject.toml requirements.txt main.py ./
COPY core ./core
COPY modules ./modules
COPY services ./services

RUN pip install --upgrade pip \
    && pip install -r requirements.txt \
    && pip install --no-deps .

RUN useradd --create-home --uid 10001 app \
    && mkdir -p /app/runtime/judge /app/runtime/ocr \
    && chown -R app:app /app/runtime

USER app

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"

CMD ["uvicorn", "modules.api.__main__:app", "--host", "0.0.0.0", "--port", "8000"]
