@echo off
title AI Novel Edit - Dev Environment
echo Starting Frontend (Vite) and Backend (Electron)...
cd /d %~dp0
npm run electron:dev
pause
