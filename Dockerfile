FROM scratch AS whisk-content-engine

FROM golang:1.27-alpine AS server
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY *.go ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server .

FROM node:24-trixie-slim AS files
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN --mount=type=cache,target=/app/.cache/optimise node scripts/site.mjs files
RUN mkdir -p /out && cp -r theme public /out/ \
 && for f in content redirects.json sitemaps.json robots.txt; do if [ -e "$f" ]; then cp -r "$f" /out/; fi; done

FROM gcr.io/distroless/static-debian13:nonroot
WORKDIR /app
COPY --from=files /out ./
COPY --from=server /out/server ./server
COPY --from=whisk-content-engine --chmod=755 / ./engine/
USER nonroot
EXPOSE 8080
# doctor: allow W140 W141
ENTRYPOINT ["/app/server"]
