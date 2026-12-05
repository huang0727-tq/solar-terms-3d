@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 二十四节气 · 本地服务 8787

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   没找到 node 命令。
  echo   请确认 D:\nodejs 已加入系统 PATH，然后重开一个窗口再试。
  echo.
  pause
  exit /b 1
)

echo.
echo   正在启动服务，浏览器会自动打开 http://127.0.0.1:8787/
echo   这个窗口不要关，关掉就等于停服务。
echo.

start "" http://127.0.0.1:8787/
node server.js

echo.
echo   服务已停止。
pause
