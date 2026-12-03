FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    g++ \
    gdb \
    python3 \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -s /bin/bash sandbox \
    && mkdir -p /opt/tracer

COPY alloc_hook.c /opt/tracer/alloc_hook.c
COPY gdb_tracer.py /opt/tracer/gdb_tracer.py
COPY entrypoint.py /opt/tracer/entrypoint.py

RUN gcc -shared -fPIC -g -O2 /opt/tracer/alloc_hook.c -o /opt/tracer/liballoc_hook.so -ldl \
    && rm -f /opt/tracer/alloc_hook.c \
    && chmod 755 /opt/tracer /opt/tracer/liballoc_hook.so /opt/tracer/gdb_tracer.py /opt/tracer/entrypoint.py

USER sandbox
WORKDIR /tmp

ENTRYPOINT ["python3", "/opt/tracer/entrypoint.py"]
