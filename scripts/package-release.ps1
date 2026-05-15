param(
  [string]$Version = "",
  [switch]$SkipChecks
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot

if (-not $Version) {
  $tag = git -C $root describe --tags --exact-match 2>$null
  if ($LASTEXITCODE -eq 0 -and $tag) {
    $Version = $tag.Trim()
  } else {
    $shortSha = (git -C $root rev-parse --short HEAD).Trim()
    $Version = "dev-$shortSha"
  }
}

if (-not $SkipChecks) {
  powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root "scripts\check-public-ready.ps1")
}

$releaseDir = Join-Path $root "releases"
$stageRoot = Join-Path $env:TEMP "interview-kb-local-package-$PID"
$stageApp = Join-Path $stageRoot "interview-kb-local"
$zipPath = Join-Path $releaseDir "interview-kb-local-$Version.zip"

Remove-Item -LiteralPath $stageRoot -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $stageApp, $releaseDir | Out-Null

$files = git -C $root -c core.quotepath=false ls-files
foreach ($file in $files) {
  if ($file -match '\.db$' -or $file -match '^backend/app\.db$') {
    throw "Refusing to package tracked database file: $file"
  }

  $source = Join-Path $root $file
  $destination = Join-Path $stageApp $file
  $destinationDir = Split-Path -Parent $destination
  New-Item -ItemType Directory -Force -Path $destinationDir | Out-Null
  Copy-Item -LiteralPath $source -Destination $destination -Force
}

Compress-Archive -Path (Join-Path $stageRoot "interview-kb-local") -DestinationPath $zipPath -Force
Remove-Item -LiteralPath $stageRoot -Recurse -Force -ErrorAction SilentlyContinue

Write-Host "Release package created: $zipPath" -ForegroundColor Green
