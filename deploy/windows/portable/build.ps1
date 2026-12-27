param([string]$Sdk, [string]$NodeLicense)
$ErrorActionPreference='Stop'
$modules = $env:PSModulePath
$env:PSModulePath = "$PSHOME\Modules;$modules"
$repo = [IO.Path]::GetFullPath("$PSScriptRoot\..\..\..")
$releases = "$repo\.data\releases"
$source = "$PSScriptRoot\客户端工程"
$original = "$releases\nomad-city-windows.zip"
if (!(Test-Path -LiteralPath $original -PathType Leaf)) { throw '请先运行 pnpm package:windows。' }
$work = New-Item -ItemType Directory -Path "$repo\.data\portable-$([guid]::NewGuid().ToString('N'))"
$oldTemp = $env:TEMP
$oldTmp = $env:TMP
try {
    $env:TEMP = $env:TMP = $work.FullName
    $version = & node.exe -p "process.version"
    if ($LASTEXITCODE) { throw '请先安装 Node.js 24.14 或更新的 24.x。' }
    if (!$NodeLicense) {
        $NodeLicense = "$work\node-LICENSE.txt"
        try {
            Invoke-WebRequest -UseBasicParsing -Uri "https://raw.githubusercontent.com/nodejs/node/$version/LICENSE" -OutFile $NodeLicense
        } catch { throw "无法取得 Node.js $version 的许可。请用 -NodeLicense 指定同版官方 LICENSE 文件。" }
    }
    $game = "$work\nomad-city-windows-game.zip"
    $full = "$work\nomad-city-windows-full.zip"
    $upgrade = "$work\nomad-city-windows-upgrade.zip"
    & node.exe "$source\pack-game.mjs" $original $game $NodeLicense
    if ($LASTEXITCODE) { throw '打包游戏原包失败。' }
    & "$source\build.ps1" -Base $work.FullName -Sdk $Sdk
    foreach ($name in '一键更新.cmd','update-game.ps1','客户端使用说明.txt','客户端更新日志.txt','portable.id') {
        Copy-Item -LiteralPath "$PSScriptRoot\$name" -Destination $work.FullName
    }
    & "$source\pack.ps1" -Base $work.FullName -Zip $game -Target $full
    & "$source\pack-client.ps1" -Base $work.FullName -Zip $upgrade
    foreach ($file in $game,$full,$upgrade) {
        $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
        $name = [IO.Path]::GetFileName($file)
        $dest = "$releases\$name"
        if ([IO.File]::Exists($dest)) {
            [IO.File]::Replace($file, $dest, [NullString]::Value)
        } else { [IO.File]::Move($file, $dest) }
        [IO.File]::WriteAllText("$dest.sha256", "$hash  $name`n")
        Write-Output "$name SHA256 $hash"
    }
} finally {
    $env:TEMP = $oldTemp
    $env:TMP = $oldTmp
    $env:PSModulePath = $modules
    if ($work.Parent.FullName -eq "$repo\.data" -and $work.Name -match '^portable-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $work.FullName -Recurse -Force
    }
}
