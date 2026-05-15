param(
  [switch]$AllowPrivateBranch,
  [switch]$SkipTests,
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$currentBranch = (git -C $root branch --show-current).Trim()
$trackedFiles = git -C $root ls-files

if ($currentBranch -eq "private" -and -not $AllowPrivateBranch) {
  throw "Current branch is private. Switch to main before publishing to GitHub."
}

$forbiddenPatterns = @(
  '\.db$',
  '^backend/app\.db$',
  '^backend/uploads/(?!\.gitkeep$)'
)

foreach ($file in $trackedFiles) {
  foreach ($pattern in $forbiddenPatterns) {
    if ($file -match $pattern) {
      throw "Forbidden tracked file for public release: $file"
    }
  }
}

$remotes = git -C $root remote -v
foreach ($line in $remotes) {
  if ($line -match '^github-public\s+' -and $line -match 'gitee\.com') {
    throw "github-public remote points to Gitee. Fix remote configuration before publishing."
  }
}

if (-not $SkipTests) {
  python -m pytest backend/tests/test_api.py -q
}

if (-not $SkipBuild) {
  Push-Location (Join-Path $root "frontend")
  cmd /d /c npm run build
  if ($LASTEXITCODE -ne 0) {
    throw "Frontend build failed."
  }
  Pop-Location
}

Write-Host "Public readiness checks passed." -ForegroundColor Green
