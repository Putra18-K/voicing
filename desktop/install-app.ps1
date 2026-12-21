$ErrorActionPreference = 'Stop'
$ScriptDir = $PSScriptRoot
$Root = Split-Path -Parent $ScriptDir
$VbsPath = Join-Path $ScriptDir 'launch-voicing.vbs'
$StopPsPath = Join-Path $ScriptDir 'stop-voicing.ps1'
$IconPath = Join-Path $ScriptDir 'voicing.ico'

$DesktopDir = [Environment]::GetFolderPath('Desktop')
$ProgramsDir = [Environment]::GetFolderPath('Programs')
$StartFolder = Join-Path $ProgramsDir 'Voicing'
New-Item -ItemType Directory -Force -Path $StartFolder | Out-Null

$Wsh = New-Object -ComObject WScript.Shell

function New-Shortcut($Path, $Target, $ArgList, $WorkDir, $Icon, $Desc) {
  $sc = $Wsh.CreateShortcut($Path)
  $sc.TargetPath = $Target
  if ($ArgList) { $sc.Arguments = $ArgList }
  $sc.WorkingDirectory = $WorkDir
  if (Test-Path $Icon) { $sc.IconLocation = "$Icon,0" }
  $sc.Description = $Desc
  $sc.Save()
}

# 1. Desktop shortcut: Voicing
New-Shortcut `
  -Path (Join-Path $DesktopDir 'Voicing.lnk') `
  -Target 'wscript.exe' `
  -ArgList "`"$VbsPath`"" `
  -WorkDir $Root `
  -Icon $IconPath `
  -Desc 'Voicing — English & Japanese Speaking Coach'

# 2. Start Menu shortcut: Voicing (top-level Programs for instant Windows Search)
New-Shortcut `
  -Path (Join-Path $ProgramsDir 'Voicing.lnk') `
  -Target 'wscript.exe' `
  -ArgList "`"$VbsPath`"" `
  -WorkDir $Root `
  -Icon $IconPath `
  -Desc 'Voicing — English & Japanese Speaking Coach'

# 3. Start Menu folder with App + Stop Server utility
New-Shortcut `
  -Path (Join-Path $StartFolder 'Voicing.lnk') `
  -Target 'wscript.exe' `
  -ArgList "`"$VbsPath`"" `
  -WorkDir $Root `
  -Icon $IconPath `
  -Desc 'Voicing — English & Japanese Speaking Coach'

New-Shortcut `
  -Path (Join-Path $StartFolder 'Stop Voicing Server.lnk') `
  -Target 'powershell.exe' `
  -ArgList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$StopPsPath`"" `
  -WorkDir $Root `
  -Icon $IconPath `
  -Desc 'Stop Voicing local background server'

Write-Output "INSTALLED:"
Write-Output "  Desktop   : $(Join-Path $DesktopDir 'Voicing.lnk')"
Write-Output "  StartMenu : $(Join-Path $ProgramsDir 'Voicing.lnk')"
Write-Output "  Folder    : $StartFolder"
