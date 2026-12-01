@echo off
rem Ikimono Photo Log - double-click launcher.
rem Starts the local server in the background (no window to keep open) and opens the app.
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0start-silent.ps1"
