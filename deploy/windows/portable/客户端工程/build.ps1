param([Parameter(Mandatory=$true)][string]$Base, [string]$Sdk)
$ErrorActionPreference = 'Stop'
$pc = $Base
$bin = Join-Path $pc '客户端组件'
$cache = Join-Path $Base '依赖'
$version = '1.0.4402.50'
$file = "microsoft.web.webview2.$version.nupkg"
if (!$Sdk) { $Sdk = Join-Path $cache $file }
elseif (!(Test-Path -LiteralPath $Sdk -PathType Leaf)) { throw '请指定本地 WebView2 SDK 包。' }
else { $Sdk = (Get-Item -LiteralPath $Sdk).FullName }
New-Item -ItemType Directory -Force -Path $bin,$cache | Out-Null
if (!(Test-Path -LiteralPath $sdk)) {
    Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/$file" -OutFile $sdk
}
if ((Get-FileHash -LiteralPath $sdk).Hash -ne 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B') {
    throw 'WebView2 SDK 校验失败。'
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($sdk)
try {
    foreach ($name in 'lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','build/native/x64/WebView2Loader.dll','LICENSE.txt','NOTICE.txt') {
        $entry = $zip.GetEntry($name)
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $bin $entry.Name), $true)
    }
} finally { $zip.Dispose() }
Copy-Item -LiteralPath "$PSScriptRoot\desktop.mjs","$PSScriptRoot\saves.mjs" -Destination $bin -Force

# Use the same 105 multi-resolution icon as the browser launcher.
$icon = Join-Path $cache 'game.ico'
Push-Location (Join-Path $PSScriptRoot '..\..\..\..')
try {
    & node.exe --input-type=module -e "import {windowsIcon} from './tools/native-icons.ts'; import fs from 'node:fs'; fs.writeFileSync(process.argv[1],windowsIcon('apps/web/public'))" $icon
    if ($LASTEXITCODE) { throw '105 icon generation failed' }
} finally { Pop-Location }

$csc = "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /warnaserror+ `
    "/win32icon:$icon" "/win32manifest:$PSScriptRoot\app.manifest" "/out:$pc\游城拓荒.exe" `
    /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll /r:Microsoft.VisualBasic.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
    "/r:$bin\Microsoft.Web.WebView2.Core.dll" "/r:$bin\Microsoft.Web.WebView2.WinForms.dll" `
    "/resource:$PSScriptRoot\resume.js,resume.js" "/resource:$PSScriptRoot\transfer.js,transfer.js" "$PSScriptRoot\Migration.cs" "$PSScriptRoot\TransferPage.cs" "$PSScriptRoot\Alerts.cs" "$PSScriptRoot\Invitations.cs" `
    "$PSScriptRoot\Program.cs" "$PSScriptRoot\GameWindow.cs" "$PSScriptRoot\Settings.cs" "$PSScriptRoot\InputHistory.cs" "$PSScriptRoot\History.cs" "$PSScriptRoot\Saves.cs" "$PSScriptRoot\Update.cs" "$PSScriptRoot\RoomQr.cs" "$PSScriptRoot\Lobby.cs" "$PSScriptRoot\Screens.cs" "$PSScriptRoot\Connection.cs"
if ($LASTEXITCODE) { throw '客户端编译失败。' }
Get-Item -LiteralPath "$pc\游城拓荒.exe" | Select-Object FullName,Length
