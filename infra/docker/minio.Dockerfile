FROM alpine:3.20

RUN apk add --no-cache curl ca-certificates libc6-compat

ARG TARGETARCH

RUN if [ "$TARGETARCH" = "arm64" ]; then \
        MINIO_ARCH="linux-arm64"; \
    else \
        MINIO_ARCH="linux-amd64"; \
    fi && \
    curl -fsSL -o /usr/bin/minio "https://dl.min.io/server/minio/release/${MINIO_ARCH}/minio" && \
    chmod +x /usr/bin/minio && \
    curl -fsSL -o /usr/bin/mc "https://dl.min.io/client/mc/release/${MINIO_ARCH}/mc" && \
    chmod +x /usr/bin/mc

VOLUME ["/data"]

EXPOSE 9000 9001

ENTRYPOINT ["minio"]
CMD ["server", "/data", "--console-address", ":9001"]
