param([switch]$Play)
$ErrorActionPreference = 'Stop'
# A package runner may inherit the module search path of PowerShell 7.
if ($PSVersionTable.PSEdition -eq 'Desktop') {
    $env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$data = [IO.Path]::GetFullPath("$PSScriptRoot\..\..\..\.data")
$package = "$data\releases\nomad-city-windows-native.zip"
if (!(Test-Path -LiteralPath $package)) { throw 'Run pnpm package:windows:native first.' }
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$stage = New-Item -ItemType Directory -Path "$data\smoke $([guid]::NewGuid().ToString('N'))"
$oldTemp = $env:TEMP
$oldTmp = $env:TMP
try {
    $env:TEMP = $env:TMP = $stage.FullName
    Write-Output "SHA256 $((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash)"
    [IO.Compression.ZipFile]::ExtractToDirectory($package, $stage.FullName)
    & $compiler /nologo /platform:x64 /codepage:65001 /warnaserror+ `
        "/out:$stage\NativeSmoke.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll `
        "/r:$stage\Microsoft.Web.WebView2.Core.dll" "/r:$stage\Microsoft.Web.WebView2.WinForms.dll" `
        "/r:$stage\NomadCity.exe" "$PSScriptRoot\Smoke.cs" "$PSScriptRoot\GameSmoke.cs"
    if ($LASTEXITCODE) { throw 'Native smoke test compilation failed.' }
    $run = @($node)
    if ($Play) { $run += "--play" }
    & "$stage\NativeSmoke.exe" @run
    if ($LASTEXITCODE) { throw 'Native smoke test failed.' }
} finally {
    $env:TEMP = $oldTemp
    $env:TMP = $oldTmp
    if ($stage.Parent.FullName -eq $data -and $stage.Name -match '^smoke [a-f0-9]{32}$') {
        # The WebView2 runtime may still be releasing its profile after form disposal.
        for ($attempt = 0; $attempt -lt 20; $attempt++) {
            try {
                Remove-Item -LiteralPath $stage.FullName -Recurse -Force
                break
            } catch {
                if ($attempt -eq 19) { throw }
                Start-Sleep -Milliseconds 500
            }
        }
    }
}
