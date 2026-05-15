param(
  [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$startBat = Join-Path $root "start.bat"
$desktop = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktop "Interview KB Local.lnk"

if (-not (Test-Path $startBat)) {
  throw "Cannot find start.bat at $startBat"
}

if ($CheckOnly) {
  Write-Host "Shortcut target: $startBat"
  Write-Host "Shortcut path: $shortcutPath"
  exit 0
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $startBat
$shortcut.WorkingDirectory = $root
$shortcut.Description = "Start Interview KB Local"
$shortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,220"
$shortcut.Save()

Write-Host "Desktop shortcut created: $shortcutPath" -ForegroundColor Green
