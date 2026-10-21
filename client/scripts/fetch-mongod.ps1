param(
  [string]$Version = "8.0.14",
  [string]$Destination = (Join-Path $PSScriptRoot "..\resources\mongod\win32-x64")
)

$ErrorActionPreference = "Stop"
$work = Join-Path $env:TEMP "labtrack-mongod-$Version"
$zip = "$work.zip"
$url = "https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-$Version.zip"

Write-Host "Downloading MongoDB Community $Version..."
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Path $work | Out-Null
Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing

Write-Host "Extracting mongod.exe..."
Expand-Archive -Path $zip -DestinationPath $work -Force
$binary = Get-ChildItem -Path $work -Filter mongod.exe -Recurse | Select-Object -First 1
if (-not $binary) { throw "mongod.exe was not found in the archive" }

New-Item -ItemType Directory -Path $Destination -Force | Out-Null
Copy-Item $binary.FullName (Join-Path $Destination "mongod.exe") -Force

Remove-Item $zip -Force -ErrorAction SilentlyContinue
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue

Write-Host "Installed $(Join-Path $Destination 'mongod.exe')"
Write-Host "The packaged app will copy it from resources/mongod into the installer."
