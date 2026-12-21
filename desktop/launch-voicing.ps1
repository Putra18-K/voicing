$ErrorActionPreference = 'SilentlyContinue'
$Root = Split-Path -Parent $PSScriptRoot
$Url = 'http://127.0.0.1:8787'
$HealthUrl = "$Url/api/health"
$LogFile = Join-Path $Root 'backend\voicing-server.log'

function Test-ServerReady {
  try {
    $res = Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 2
    return $res.StatusCode -eq 200
  } catch {
    return $false
  }
}

# 1. Start local FastAPI backend silently if not already healthy
if (-not (Test-ServerReady)) {
  $py = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
  if (-not $py) { $py = (Get-Command python.exe -ErrorAction SilentlyContinue).Source }
  if ($py) {
    Start-Process -FilePath $py `
      -ArgumentList '-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', '8787' `
      -WorkingDirectory $Root `
      -WindowStyle Hidden
  }

  for ($i = 0; $i -lt 30; $i++) {
    if (Test-ServerReady) { break }
    Start-Sleep -Milliseconds 500
  }
}

# 2. Launch standalone desktop app window with dedicated profile & mic persistence
$AppProfile = Join-Path $env:LOCALAPPDATA 'Voicing\Profile'
New-Item -ItemType Directory -Force -Path $AppProfile | Out-Null

$Candidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$Browser = $Candidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($Browser) {
  Start-Process -FilePath $Browser -ArgumentList @(
    "--app=$Url",
    "--user-data-dir=$AppProfile",
    "--window-size=1320,860",
    "--no-first-run",
    "--no-default-browser-check"
  )
} else {
  Start-Process $Url
}
