# Legacy image kept only for reference. The judge no longer launches a Docker
# container per evaluation; it uses bubblewrap inside the backend container
# (see api/Dockerfile and docs/architecture.md).
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends gcc g++ && rm -rf /var/lib/apt/lists/*
