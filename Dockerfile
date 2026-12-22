# Multi-stage build for the Next.js app (standalone output).
# Produces a small runtime image that runs `node server.js`.

# ---- deps: install production+build deps ----
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- builder: compile the standalone bundle ----
FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Next telemetry off in CI-like builds.
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build
# systemblick (req-055) als EINE Datei ohne Abhängigkeiten: dem Laufzeit-Abbild
# unten fehlen tsx und die Quellen unter lib/, mit denen das Worker-Abbild es
# startet. esbuild ist hier ohnehin da (über vitest/vite).
RUN node_modules/.bin/esbuild worker/systemblick.ts --bundle --platform=node \
    --target=node22 --format=cjs "--banner:js=#!/usr/bin/env node" \
    --outfile=/app/systemblick \
  && chmod 755 /app/systemblick

# ---- runner: minimal runtime ----
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# git at runtime: "Auf appbaua umstellen" (req-012) clones the appbaua source and
# the target repo from inside the app and pushes to the target's dev branch — or
# to its default branch when it has no dev (req-013).
#
# bash: Claude Code runs every shell command of its Bash tool through bash, and
# Alpine ships only busybox sh (same pattern as bug-016 in Dockerfile.worker).
# Without it the chat (req-040) can read a file whose path it already knows but
# can't search, list, or run anything (bug-035).
#
# SHELL=/bin/bash: the CLI refuses to run commands without SHELL set, even with
# bash installed — Alpine leaves it unset (bug-035).
#
# rg (ripgrep) deliberately NOT added: the CLI binary bundles its own ripgrep
# (confirmed via `strings` on the installed claude binary — it embeds
# `@vscode/ripgrep`) and never shells out to a system `rg`, so the package
# would only cost image size without changing search behaviour.
#
# The Claude Code CLI: the chat (req-040) runs in this container and calls the
# same runClaude as the worker. Without it every message answered "Claude-Code-
# CLI nicht verfügbar" (bug-028).
RUN apk add --no-cache git bash \
  && npm install -g @anthropic-ai/claude-code
ENV SHELL=/bin/bash

# Where that rollout clones repos (must be writable by the app user).
ENV WORKER_WORKDIR=/work

# The chat's own working copy (req-040 AC15), on its own volume so a deploy
# does not wipe it out from under a running Claude session (bug-029).
ENV CHAT_WORKDIR=/chat-work

# Claude Code auth lives here too (claude-home volume, mounted read-only — see
# docker-compose.yml). Without this HOME points at /home/nextjs and the CLI
# never finds the subscription login (bug-028).
ENV HOME=/claude-home

# Run as non-root.
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

# Standalone server + static assets. schema.sql is traced in via
# outputFileTracingIncludes and lands under lib/ in the standalone tree.
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
# Icons und Manifest für den Homebildschirm; der Standalone-Build nimmt public/ nicht mit.
COPY --from=builder /app/public ./public

# systemblick (req-055): auch der Chat sieht damit nach, wie es dem laufenden
# System geht — nur lesend, über den lesenden Zugang des health-agent
# (SYSTEM_INSPECT_URL in docker-compose.yml), nie über einen eigenen Socket.
COPY --from=builder /app/systemblick /usr/local/bin/systemblick

# Directory for the JSON fallback store (used only when DATABASE_URL is unset),
# the work dir for the appbaua rollout (req-012), and the chat's own working
# copy (bug-029).
#
# /claude-home/.claude/projects also gets created here: docker-compose.yml
# mounts a SEPARATE writable volume over exactly this subpath of the
# read-only claude-home volume (bug-032). Claude Code keeps its sessions
# there, named after the cwd — with claude-home entirely read-only (bug-028),
# the chat could never write one, so EVERY turn, not just one after a
# restart, found no session to resume. A named volume adopts the ownership
# this directory already has in the image on first mount, so without the
# chown below it would come up owned by root and stay unwritable for nextjs.
RUN mkdir -p .data /work /chat-work /claude-home/.claude/projects \
  && chown -R nextjs:nodejs .data /work /chat-work /claude-home

# bug-045: welcher Stand hier läuft, für /api/version. Der Deploy-Workflow
# reicht die Commit-Kennung durch (docker-compose.yml build.args); so weiß der
# Worker nach dem Push, ob dev schon seine Fassung ausliefert. Erst hier, damit
# eine neue Kennung den Build-Cache der Schichten davor nicht verwirft.
ARG APP_COMMIT=""
ENV APP_COMMIT=${APP_COMMIT}

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

CMD ["node", "server.js"]
