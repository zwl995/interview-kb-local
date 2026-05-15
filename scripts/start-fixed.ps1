$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$backendUrl = "http://127.0.0.1:8000"
$frontendPort = 5173
$frontendUrl = "http://localhost:$frontendPort"

Write-Host "Interview KB Local launcher" -ForegroundColor Cyan
Write-Host "Project path: $root"

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
  throw "python was not found. Install Python and add it to PATH."
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "node was not found. Install Node.js and add it to PATH."
}

if (-not (Test-Path (Join-Path $backend "requirements.txt"))) {
  throw "Missing backend requirements file: backend\requirements.txt"
}

if (-not (Test-Path (Join-Path $frontend "package.json"))) {
  throw "Missing frontend package file: frontend\package.json"
}

Write-Host "Checking backend dependencies..."
Push-Location $backend
python -m pip install -r requirements.txt
Pop-Location

Write-Host "Checking frontend dependencies..."
if (-not (Test-Path (Join-Path $frontend "node_modules"))) {
  Push-Location $frontend
  cmd /c npm install
  if ($LASTEXITCODE -ne 0) {
    throw "Frontend dependency installation failed."
  }
  Pop-Location
}

function Stop-ProcessTree {
  param(
    [Parameter(Mandatory = $true)]
    [int]$ProcessId
  )

  $children = Get-CimInstance Win32_Process -Filter "ParentProcessId = $ProcessId" -ErrorAction SilentlyContinue
  foreach ($child in $children) {
    Stop-ProcessTree -ProcessId $child.ProcessId
  }

  $process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
  if ($process) {
    Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
  }
}

function Get-ProcessCommandLine {
  param(
    [Parameter(Mandatory = $true)]
    [int]$ProcessId
  )

  $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
  if ($processInfo) {
    return $processInfo.CommandLine
  }

  return ""
}

function Test-IsProjectProcess {
  param(
    [Parameter(Mandatory = $true)]
    [string]$CommandLine
  )

  return $CommandLine.Contains($root) `
    -or $CommandLine.Contains($backend) `
    -or $CommandLine.Contains($frontend) `
    -or $CommandLine.Contains("uvicorn app.main:app")
}

function Clear-ProjectPort {
  param(
    [Parameter(Mandatory = $true)]
    [int]$Port
  )

  $connections = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  foreach ($connection in $connections) {
    $processId = $connection.OwningProcess
    if ($processId -eq $PID) {
      continue
    }

    $commandLine = Get-ProcessCommandLine -ProcessId $processId
    if (Test-IsProjectProcess -CommandLine $commandLine) {
      Write-Host "Stopping stale project process on port ${Port}: PID $processId" -ForegroundColor Yellow
      Stop-ProcessTree -ProcessId $processId
    }
  }
}

function Assert-PortAvailable {
  param(
    [Parameter(Mandatory = $true)]
    [int]$Port,
    [Parameter(Mandatory = $true)]
    [string]$ServiceName
  )

  $connections = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if (-not $connections) {
    return
  }

  $details = foreach ($connection in $connections) {
    $process = Get-Process -Id $connection.OwningProcess -ErrorAction SilentlyContinue
    $commandLine = Get-ProcessCommandLine -ProcessId $connection.OwningProcess
    "PID $($connection.OwningProcess) $($process.ProcessName): $commandLine"
  }

  throw "$ServiceName port $Port is already in use by another process. Close that process and run this launcher again.`n$($details -join "`n")"
}

function Find-AvailablePort {
  param(
    [Parameter(Mandatory = $true)]
    [int]$StartPort,
    [Parameter(Mandatory = $true)]
    [int]$EndPort
  )

  for ($port = $StartPort; $port -le $EndPort; $port++) {
    $connections = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if (-not $connections) {
      return $port
    }
  }

  throw "No available frontend port found between $StartPort and $EndPort."
}

function Start-LocalService {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Name,
    [Parameter(Mandatory = $true)]
    [string]$FilePath,
    [Parameter(Mandatory = $true)]
    [string[]]$ArgumentList,
    [Parameter(Mandatory = $true)]
    [string]$WorkingDirectory
  )

  Write-Host "Starting ${Name}..."
  $process = Start-Process `
    -FilePath $FilePath `
    -ArgumentList $ArgumentList `
    -WorkingDirectory $WorkingDirectory `
    -NoNewWindow `
    -PassThru

  if (-not $process) {
    throw "Failed to start $Name."
  }

  [pscustomobject]@{
    Name = $Name
    Process = $process
  }
}

function Assert-ServiceRunning {
  param(
    [Parameter(Mandatory = $true)]
    [object]$Service
  )

  $Service.Process.Refresh()
  if ($Service.Process.HasExited) {
    throw "$($Service.Name) exited during startup with code $($Service.Process.ExitCode)."
  }
}

$services = @()

try {
  Clear-ProjectPort -Port 8000
  for ($port = 5173; $port -le 5183; $port++) {
    Clear-ProjectPort -Port $port
  }

  Assert-PortAvailable -Port 8000 -ServiceName "Backend"
  $frontendPort = Find-AvailablePort -StartPort 5173 -EndPort 5183
  $frontendUrl = "http://localhost:$frontendPort"

  Write-Host "Starting backend: $backendUrl"
  $backendService = Start-LocalService `
    -Name "backend" `
    -FilePath "python" `
    -ArgumentList @("-m", "uvicorn", "app.main:app", "--reload", "--host", "127.0.0.1", "--port", "8000") `
    -WorkingDirectory $backend
  $services += $backendService

  Start-Sleep -Seconds 2
  Assert-ServiceRunning -Service $backendService

  Write-Host "Starting frontend: $frontendUrl"
  $frontendService = Start-LocalService `
    -Name "frontend" `
    -FilePath "cmd.exe" `
    -ArgumentList @("/d", "/c", "npm run dev -- --port $frontendPort --strictPort") `
    -WorkingDirectory $frontend
  $services += $frontendService

  Write-Host "Waiting for services..."
  Start-Sleep -Seconds 5
  Assert-ServiceRunning -Service $backendService
  Assert-ServiceRunning -Service $frontendService

  try {
    Invoke-WebRequest -Uri "$backendUrl/api/directions" -UseBasicParsing -TimeoutSec 5 | Out-Null
    Write-Host "Backend is ready: $backendUrl" -ForegroundColor Green
  } catch {
    Write-Host "Backend is still starting. Try again soon: $backendUrl" -ForegroundColor Yellow
  }

  try {
    Invoke-WebRequest -Uri $frontendUrl -UseBasicParsing -TimeoutSec 5 | Out-Null
    Write-Host "Frontend is ready: $frontendUrl" -ForegroundColor Green
  } catch {
    Write-Host "Frontend is still starting. Try again soon: $frontendUrl" -ForegroundColor Yellow
  }

  Start-Process $frontendUrl

  Write-Host ""
  Write-Host "App URL: $frontendUrl" -ForegroundColor Cyan
  Write-Host "API docs: $backendUrl/docs"
  Write-Host "Database file: $(Join-Path $backend 'app.db')"
  Write-Host ""
  Write-Host "Keep this terminal open while using the app. Close it or press Ctrl+C to stop all services." -ForegroundColor Cyan

  while ($true) {
    foreach ($service in $services) {
      $service.Process.Refresh()
      if ($service.Process.HasExited) {
        throw "$($service.Name) exited with code $($service.Process.ExitCode)."
      }
    }

    Start-Sleep -Seconds 1
  }
} finally {
  if ($services.Count -gt 0) {
    Write-Host ""
    Write-Host "Stopping services..."

    for ($i = $services.Count - 1; $i -ge 0; $i--) {
      Stop-ProcessTree -ProcessId $services[$i].Process.Id
    }

    Write-Host "Services stopped."
  }
}

