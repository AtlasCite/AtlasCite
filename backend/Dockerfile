FROM ghcr.io/astral-sh/uv:0.11.8 AS uv
FROM python:3.12.13-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

WORKDIR /app
COPY --from=uv /uv /uvx /bin/
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-group eval
COPY app ./app

RUN groupadd --system --gid 1001 atlascite \
    && useradd --system --uid 1001 --gid atlascite atlascite \
    && chown -R atlascite:atlascite /app

USER atlascite
EXPOSE 8000
CMD ["/app/.venv/bin/uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
