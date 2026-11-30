# Build webapp then native Windows .exe. No Node/npm.
$ErrorActionPreference = "Stop"
Push-Location "$PSScriptRoot\..\webapp"
bun install
bun run build
Pop-Location

Push-Location $PSScriptRoot
# Pick up MSVC if VS Build Tools is installed.
$vcvars = Get-ChildItem "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" -ErrorAction SilentlyContinue
$vcvarsX = Get-ChildItem "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvarsall.bat" -ErrorAction SilentlyContinue
if ($vcvars) { cmd /c "`"$($vcvars.FullName)`" >nul 2>&1 && cargo build --release" }
elseif ($vcvarsX) { cmd /c "`"$($vcvarsX.FullName)`" x64 >nul 2>&1 && cargo build --release" }
else { cargo build --release }
Pop-Location

Write-Host "Built: $PSScriptRoot\target\release\texworks.exe"
