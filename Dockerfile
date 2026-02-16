# ===========================
# Stage 1: Build (编译环境)
# ===========================
FROM ubuntu:22.04 AS builder

RUN apt-get update && apt-get install -y \
    cmake \
    g++ \
    make \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .

# Build C++ server (CMake -> board_game_tools)
RUN mkdir -p build && cd build && \
    cmake -DCMAKE_RUNTIME_OUTPUT_DIRECTORY=.. .. && \
    make -j4

# ===========================
# Stage 1.5: Pack (裁剪运行所需文件)
# ===========================
FROM builder AS pack

# Keep only web assets under /app (remove build + sources from runtime root)
RUN rm -rf /app/build \
    && rm -f /app/board_game_tools /app/static_server.cpp /app/CMakeLists.txt /app/build.sh \
    && rm -f /app/.gitignore /app/.dockerignore /app/Dockerfile /app/docker-compose.yml /app/README.md

# ===========================
# Stage 2: Runtime (运行环境)
# ===========================
FROM ubuntu:22.04

# Web root inside container
WORKDIR /app

# Install binary to a stable location (so /app can be bind-mounted without overriding it)
COPY --from=builder /app/board_game_tools /usr/local/bin/board_game_tools

# Copy only packed runtime files (served from /app)
COPY --from=pack /app/ /app/

EXPOSE 8887

CMD ["/usr/local/bin/board_game_tools"]
