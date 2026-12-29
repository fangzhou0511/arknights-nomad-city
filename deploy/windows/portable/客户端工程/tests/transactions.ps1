$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules;$env:PSModulePath"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root=[IO.Path]::GetFullPath("$PSScriptRoot\..\..\..\..\..")
$releases="$root\.data\releases"
$stage=New-Item -ItemType Directory -Path "$root\.data\move-$([guid]::NewGuid().ToString('N').Substring(0,10))"
$env:TEMP=$env:TMP=$stage.FullName
$env:NODE_OPTIONS=$null
$source=(Split-Path -Parent $PSScriptRoot)
$inputFiles=(Get-ChildItem "$source\*.cs").FullName
Write-Output "Windows transfer and update fixtures $stage"
foreach($role in 'source','target'){
    [IO.Compression.ZipFile]::ExtractToDirectory("$releases\nomad-city-windows-full.zip", "$stage\$role")
    $pc="$stage\$role\游城拓荒"
    $bin="$pc\客户端组件"
    Set-Content -LiteralPath "$pc\isolated-test" -Value 'test'
    Copy-Item -LiteralPath (Get-ChildItem "$bin\*.dll").FullName -Destination $pc
    & "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /main:Transactions /platform:x64 /codepage:65001 `
        "/out:$pc\Transactions.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll `
        /r:Microsoft.VisualBasic.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
        "/r:$bin\Microsoft.Web.WebView2.Core.dll" "/r:$bin\Microsoft.Web.WebView2.WinForms.dll" `
        "/resource:$source\resume.js,resume.js" "/resource:$source\transfer.js,transfer.js" $inputFiles "$PSScriptRoot\Transactions.cs"
    if ($LASTEXITCODE) { throw 'Compilation failed' }
    Push-Location "$pc\游戏文件"
    try {
        & ".\node\node.exe" "$PSScriptRoot\fixture.mjs"
        if ($LASTEXITCODE) { throw 'Cannot create isolated room' }
    } finally { Pop-Location }
    & "$pc\Transactions.exe" $role "$stage\data.nomadmove" "$releases\nomad-city-windows-game.zip"
    if ($LASTEXITCODE) { throw "Failed $role transactions" }
}

# A non-portable installation must be rejected before writing a backup or marker.
[IO.Compression.ZipFile]::ExtractToDirectory("$releases\nomad-city-windows-upgrade.zip","$stage\upgrade")
$script = (Get-Item "$stage\upgrade\*\client-update.ps1").FullName
$foreign = New-Item -ItemType Directory -Path "$stage\foreign"
New-Item -ItemType Directory -Path "$foreign\游戏文件" | Out-Null
$blocked = $false
try { & $script -Root $foreign.FullName }
catch { if ($_.Exception.Message -notmatch '仅能升级独立便携版') {throw}; $blocked=$true }
if (!$blocked -or @(Get-ChildItem -Force -LiteralPath $foreign.FullName).Count -ne 1) { throw 'Wrong channel accepted.' }
Write-Output 'PASS non-portable installation refused before writes'

$payload = Join-Path (Split-Path -Parent $script) '载荷\客户端使用说明.txt'
[IO.File]::AppendAllText($payload, 'broken')
$before = (Get-FileHash -LiteralPath "$pc\客户端使用说明.txt").Hash
$blocked = $false
try { & $script -Root $pc }
catch { if ($_.Exception.Message -notmatch '文件校验失败') {throw}; $blocked=$true }
if (!$blocked -or (Test-Path -LiteralPath "$pc\客户端升级备份") -or
    (Get-FileHash -LiteralPath "$pc\客户端使用说明.txt").Hash -ne $before) { throw 'Broken upgrade not rejected.' }
Write-Output 'PASS corrupt launcher payload refused before writes'
