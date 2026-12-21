$ErrorActionPreference = 'SilentlyContinue'
# Stop any running uvicorn backend.main:app process on port 8787
$conns = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conns) {
  if ($c.OwningProcess -gt 0) {
    Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
  }
}
Write-Host "Voicing background server stopped."
