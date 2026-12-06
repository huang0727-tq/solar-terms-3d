#!/bin/bash
# 启动脚本：首次冷启动时把 Node 下到 /tmp 并复用
set -u

NODE_DIR=/tmp/node
VER=v22.11.0
BASE=https://cdn.npmmirror.com/binaries/node/$VER

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 2 --connect-timeout 8 "$1" -o "$2"
  else
    wget -q -T 15 "$1" -O "$2"
  fi
}

if [ ! -x "$NODE_DIR/bin/node" ]; then
  echo "[boot] installing node $VER ..."
  mkdir -p "$NODE_DIR"
  ok=0
  if fetch "$BASE/node-$VER-linux-x64.tar.xz" /tmp/n.xz; then
    tar -xJf /tmp/n.xz -C "$NODE_DIR" --strip-components=1 2>/dev/null && ok=1
    rm -f /tmp/n.xz
  fi
  if [ "$ok" = "0" ]; then
    echo "[boot] xz failed, fallback to tar.gz"
    fetch "$BASE/node-$VER-linux-x64.tar.gz" /tmp/n.tgz || { echo "[boot] download failed"; exit 1; }
    tar -xzf /tmp/n.tgz -C "$NODE_DIR" --strip-components=1 || { echo "[boot] extract failed"; exit 1; }
    rm -f /tmp/n.tgz
  fi
  echo "[boot] node ready: $("$NODE_DIR/bin/node" -v)"
fi

export PATH="$NODE_DIR/bin:$PATH"
exec "$NODE_DIR/bin/node" server.js
