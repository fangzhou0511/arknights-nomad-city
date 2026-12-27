param([string]$Zip)
$ErrorActionPreference = 'Stop'
if ([IO.File]::ReadAllText("$PSScriptRoot\portable.id").Trim() -cne 'nomad-city-windows-portable-v1') {
    throw '请在独立的便携版目录更新游戏。'
}
# Both entry points must keep the transaction open until the real board passes validation.
$exe = Join-Path $PSScriptRoot '游城拓荒.exe'
if (!(Test-Path -LiteralPath $exe -PathType Leaf) -or
    [Reflection.AssemblyName]::GetAssemblyName($exe).Version -lt [version]'1.3.0.0') {
    throw '请先安装 1.3.0 或更高版本的 Windows 客户端。'
}
$arguments = '--update'
if ($Zip) {
    $file = Get-Item -LiteralPath $Zip
    if ($file.PSIsContainer -or $file.Extension -ne '.zip') { throw '请选择游戏原包 ZIP。' }
    $arguments += ' "' + $file.FullName + '"'
}
Start-Process -FilePath $exe -WorkingDirectory $PSScriptRoot -ArgumentList $arguments
Write-Host '已打开更新与修复入口。游戏损坏时请选择直接修复。'
