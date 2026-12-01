param(
  [int]$Port = 4173,
  [switch]$NoBrowser
)

# This works both when invoked as a .ps1 file and when run from a PowerShell prompt.
$appRoot = $PSScriptRoot
if (-not $appRoot -and $MyInvocation.MyCommand.Path) { $appRoot = Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $appRoot) { $appRoot = (Get-Location).Path }

$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) {
  $bundledNode = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
  if (Test-Path -LiteralPath $bundledNode) { $node = Get-Item -LiteralPath $bundledNode }
}
if (-not $node) { throw 'Node executable not found. Install Node.js or run this script inside Codex Desktop.' }

$nodePath = if ($node.Source) { $node.Source } else { $node.FullName }
$serverFile = Join-Path $appRoot 'local-server.mjs'
if (-not (Test-Path -LiteralPath $serverFile)) { throw "local-server.mjs was not found in $appRoot . Run start-app.ps1 from the app folder." }

$server = Start-Process -FilePath $nodePath -ArgumentList $serverFile, '--port', $Port -WorkingDirectory $appRoot -WindowStyle Hidden -PassThru
$started = $false

try {
  for ($attempt = 0; $attempt -lt 30 -and -not $started; $attempt++) {
    Start-Sleep -Milliseconds 200
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
      $task = $client.ConnectAsync('127.0.0.1', $Port)
      if ($task.Wait(150) -and $client.Connected) { $started = $true }
    } catch { } finally { $client.Dispose() }
    if ($server.HasExited) { break }
  }

  if (-not $started) { throw 'The local app server could not start. Install Node.js and run this script again.' }
  $url = "http://127.0.0.1:$Port/index.html"
  if (-not $NoBrowser) { Start-Process $url }
  Write-Host "Ikimono Photo Log is running at $url . Keep this window open while using the app."
  Wait-Process -Id $server.Id
} finally {
  if (Get-Process -Id $server.Id -ErrorAction SilentlyContinue) { Stop-Process -Id $server.Id -Force }
}
