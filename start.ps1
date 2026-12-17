param(
  [ValidateSet('start', 'dev', 'build', 'install', 'test')]
  [string]$Mode = 'start',
  [int]$Port = 3000
)

$ErrorActionPreference = 'Stop'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  $candidates = @(
    'C:\Program Files\nodejs',
    'C:\Program Files (x86)\nodejs',
    'C:\Program Files\Microsoft Visual Studio\18\Community\MSBuild\Microsoft\VisualStudio\NodeJs',
    'C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Microsoft\VisualStudio\NodeJs'
  )
  foreach ($dir in $candidates) {
    if (Test-Path (Join-Path $dir 'node.exe')) {
      $env:PATH = "$dir;$env:PATH"
      Write-Host "[MochiPoly] Da tim thay Node.js tai: $dir" -ForegroundColor DarkYellow
      break
    }
  }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error 'Khong tim thay Node.js. Vui long cai Node.js 18+ (khuyen nghi 22 LTS).'
  exit 1
}

Push-Location $PSScriptRoot
try {
  $env:PORT = "$Port"
  switch ($Mode) {
    'install' {
      npm install
      npm --prefix client install
    }
    'build' {
      if (-not (Test-Path 'client\node_modules')) { npm --prefix client install }
      npm run build
    }
    'test' {
      npm test
    }
    'dev' {
      if (-not (Test-Path 'node_modules')) { npm install }
      if (-not (Test-Path 'client\node_modules')) { npm --prefix client install }
      Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$env:PATH='$env:PATH'; Set-Location '$PSScriptRoot'; `$env:PORT='$Port'; node server/index.js"
      npm --prefix client run dev
    }
    'start' {
      if (-not (Test-Path 'node_modules')) { npm install }
      if (-not (Test-Path 'client\dist\index.html')) {
        if (-not (Test-Path 'client\node_modules')) { npm --prefix client install }
        Write-Host '[MochiPoly] Dang build giao dien...' -ForegroundColor Cyan
        npm run build
      }
      node server/index.js
    }
  }
} finally {
  Pop-Location
}
