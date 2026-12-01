# Ikimono Photo Log - silent launcher
# Starts the local server as a detached hidden process (if not already running),
# then opens the app in the browser. This script exits immediately;
# the server keeps running in the background until the PC is restarted
# or stop-app.bat is used.
$ErrorActionPreference = 'SilentlyContinue'
$appRoot = $PSScriptRoot
if (-not $appRoot -and $MyInvocation.MyCommand.Path) { $appRoot = Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $appRoot) { $appRoot = (Get-Location).Path }
$port = 4173
$url = "http://127.0.0.1:$port/index.html"
$logFile = Join-Path $appRoot 'server-log.txt'

function Test-Port {
  $client = [System.Net.Sockets.TcpClient]::new()
  try {
    $task = $client.ConnectAsync('127.0.0.1', $port)
    return ($task.Wait(200) -and $client.Connected)
  } catch { return $false } finally { $client.Dispose() }
}

if (-not (Test-Port)) {
  $node = Get-Command node.exe -ErrorAction SilentlyContinue
  if (-not $node) {
    $bundledNode = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
    if (Test-Path -LiteralPath $bundledNode) { $node = Get-Item -LiteralPath $bundledNode }
  }
  if ($node) {
    $nodePath = if ($node.Source) { $node.Source } else { $node.FullName }
    $serverFile = Join-Path $appRoot 'local-server.mjs'
    Start-Process -FilePath $nodePath -ArgumentList "`"$serverFile`"", '--port', $port -WorkingDirectory $appRoot -WindowStyle Hidden -RedirectStandardOutput $logFile -RedirectStandardError "$logFile.err"
    for ($i = 0; $i -lt 25 -and -not (Test-Port); $i++) { Start-Sleep -Milliseconds 200 }
  }
}
Start-Process $url
