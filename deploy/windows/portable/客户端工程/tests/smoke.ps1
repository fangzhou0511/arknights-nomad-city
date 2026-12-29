param([Parameter(Mandatory=$true)][string]$Package,[Parameter(Mandatory=$true)][string]$GameZip)
$ErrorActionPreference='Stop'
$env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
$full=(Get-Item -LiteralPath $Package).FullName
$orig=(Get-Item -LiteralPath $GameZip).FullName
Set-Location (Split-Path $PSScriptRoot)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stage = [IO.Path]::GetFullPath("$PSScriptRoot\..\..\..\..\..\.data\smoke-$([guid]::NewGuid().ToString('N').Substring(0,10))")
$port = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,3000)
try { $port.ExclusiveAddressUse=$true; $port.Start() }
catch { throw '端口 3000 正在使用，无法在隔离环境启动。' }
finally { $port.Stop() }
[void][IO.Directory]::CreateDirectory("$stage\temp")
$env:TEMP = $env:TMP = "$stage\temp"
$env:WEBVIEW2_USER_DATA_FOLDER = $null
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $null
$env:NODE_OPTIONS = $null
Write-Host "隔离测试目录 $stage"
[IO.Compression.ZipFile]::ExtractToDirectory($full,$stage)
$smoke=Join-Path $stage '游城拓荒'
Copy-Item -LiteralPath "$PSScriptRoot/resume-room.js" -Destination $smoke
$bin="$smoke/客户端组件";
Copy-Item -LiteralPath (Get-ChildItem "$bin/*.dll").FullName -Destination $smoke -Force;
 $all=(Get-ChildItem *.cs).FullName;
 & "$env:windir/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /target:exe /main:Harness /platform:x64 /codepage:65001 "/out:$smoke/Harness.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll /r:Microsoft.VisualBasic.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll "/r:$bin/Microsoft.Web.WebView2.Core.dll" "/r:$bin/Microsoft.Web.WebView2.WinForms.dll" /resource:resume.js,resume.js /resource:transfer.js,transfer.js $all tests\Harness.cs;
if($LASTEXITCODE){throw 'compile'};
Set-Content -LiteralPath "$smoke/isolated-test" -Value 'test';
 & "$smoke/Harness.exe" $orig
exit $LASTEXITCODE
