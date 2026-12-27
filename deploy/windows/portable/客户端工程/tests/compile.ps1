param([string]$Sdk)
$ErrorActionPreference = 'Stop'
$source = Split-Path -Parent $PSScriptRoot
$data = [IO.Path]::GetFullPath("$PSScriptRoot\..\..\..\..\..\.data")
$build = New-Item -ItemType Directory -Path "$data\compile-$([guid]::NewGuid().ToString('N'))"
$env:TEMP = $env:TMP = $build.FullName
$env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
& "$source\build.ps1" -Base $build.FullName -Sdk $Sdk
