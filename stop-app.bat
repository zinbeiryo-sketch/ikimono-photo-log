@echo off
rem Ikimono Photo Log - stops the background local server on port 4173.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = Get-NetTCPConnection -LocalPort 4173 -State Listen -ErrorAction SilentlyContinue; if ($c) { $c.OwningProcess | Select-Object -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }; Write-Host 'Ikimono Photo Log server stopped.' } else { Write-Host 'Server is not running.' }; Start-Sleep -Seconds 2"
