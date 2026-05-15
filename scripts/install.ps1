param(
  [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$venv = Join-Path $backend ".venv"
$dataRoot = Join-Path $env:LOCALAPPDATA "InterviewKBLocal"
$uploadRoot = Join-Path $dataRoot "uploads"
$backupRoot = Join-Path $dataRoot "backups"

function Assert-Command {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Name,
    [Parameter(Mandatory = $true)]
    [string]$InstallHint
  )

  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "$Name was not found. $InstallHint"
  }
}

Write-Host "Interview KB Local installer" -ForegroundColor Cyan
Write-Host "Project path: $root"

Assert-Command -Name "python" -InstallHint "Install Python from https://www.python.org/downloads/ and enable Add python.exe to PATH."
Assert-Command -Name "node" -InstallHint "Install Node.js LTS from https://nodejs.org/."
Assert-Command -Name "npm" -InstallHint "Install Node.js LTS from https://nodejs.org/."

New-Item -ItemType Directory -Force -Path $dataRoot, $uploadRoot, $backupRoot | Out-Null
Write-Host "Data directory: $dataRoot"

if ($CheckOnly) {
  Write-Host "CheckOnly completed. Dependencies were not installed." -ForegroundColor Green
  exit 0
}

if (-not (Test-Path $venv)) {
  Write-Host "Creating Python virtual environment..."
  python -m venv $venv
}

$python = Join-Path $venv "Scripts\python.exe"
if (-not (Test-Path $python)) {
  throw "Virtual environment python was not found at $python"
}

Write-Host "Installing backend dependencies..."
& $python -m pip install --upgrade pip
& $python -m pip install -r (Join-Path $backend "requirements.txt")

Write-Host "Installing frontend dependencies..."
Push-Location $frontend
cmd /d /c npm ci
if ($LASTEXITCODE -ne 0) {
  throw "Frontend dependency installation failed."
}
Pop-Location

try {
  powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root "scripts\create-shortcut.ps1")
} catch {
  Write-Host "Desktop shortcut was not created: $($_.Exception.Message)" -ForegroundColor Yellow
}

Write-Host "Installation completed." -ForegroundColor Green
