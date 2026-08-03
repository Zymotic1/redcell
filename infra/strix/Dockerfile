# Strix runner — the open-source browser-native AI web-pentester (usestrix/strix), packaged so the
# control-plane can dispatch it as a specialist engine. Strix spawns its own tool sandbox
# (ghcr.io/usestrix/strix-sandbox) via the mounted host Docker socket, so it needs the Docker CLI.
# RedCell orchestrates it (a tested tool); it performs the browser testing PentAGI can't do natively.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
        git curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
# Static Docker CLI (client only) — talks to the mounted host socket to spawn the strix sandbox.
RUN curl -fsSL https://download.docker.com/linux/static/stable/x86_64/docker-27.5.1.tgz -o /tmp/d.tgz \
    && tar -xzf /tmp/d.tgz -C /tmp \
    && mv /tmp/docker/docker /usr/local/bin/docker \
    && chmod +x /usr/local/bin/docker \
    && rm -rf /tmp/d.tgz /tmp/docker
RUN pip install --no-cache-dir strix-agent || pip install --no-cache-dir strix
WORKDIR /work
ENTRYPOINT ["strix"]
