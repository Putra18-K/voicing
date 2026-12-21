$ErrorActionPreference = 'SilentlyContinue'
$DesktopLink = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Voicing.lnk'
$StartLink = Join-Path ([Environment]::GetFolderPath('Programs')) 'Voicing.lnk'
$StartFolder = Join-Path ([Environment]::GetFolderPath('Programs')) 'Voicing'

& (Join-Path $PSScriptRoot 'stop-voicing.ps1')
Remove-Item -Force $DesktopLink -ErrorAction SilentlyContinue
Remove-Item -Force $StartLink -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force $StartFolder -ErrorAction SilentlyContinue
Write-Output "Voicing shortcuts removed cleanly."
