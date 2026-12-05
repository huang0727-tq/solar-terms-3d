@echo off
chcp 65001 >nul
title 二十四节气3D · 打包 APK
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\build-apk.ps1"
echo.
pause
