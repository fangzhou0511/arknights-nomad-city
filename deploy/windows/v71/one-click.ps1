$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules;$env:PSModulePath"
$base=Split-Path -Parent $PSScriptRoot
$live=Join-Path $base '游城拓荒'
$expected=Get-Content -LiteralPath "$PSScriptRoot\v71.json" -Raw -Encoding UTF8 | ConvertFrom-Json
if ($expected.version -notmatch '^\d+\.\d+\.\d+$') {throw '清单版本无效。'}
$zip=Join-Path $base "安装包\游戏原包\游城拓荒-v$($expected.version)-配V71.zip"
$out=Join-Path $base '安装包\一键打包'
foreach($p in @($live,"$base\安装包","$base\安装包\游戏原包",$out,$zip,"$live\客户端组件")){
    if ((Get-Item -LiteralPath $p).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "不能从链接读取或写入：$p"}
}

if ((Get-FileHash -LiteralPath $zip).Hash -ne $expected.game) {throw 'V71 原包校验失败。请恢复本次构建的游戏原包。'}
if ((Get-Content -LiteralPath "$live\portable.id" -Raw).Trim() -cne 'nomad-city-windows-portable-v1'){throw '便携版标识不符。'}
if ($expected.files.Count -ne 13){throw 'V71 清单不完整。'}
foreach ($file in $expected.files){
    if($file.name -notmatch '^(客户端组件/)?[^\\/:]+$' -or $file.name.Contains('..')){throw '清单路径无效。'}
    $path=Join-Path $live $file.name
    if ((Get-FileHash -LiteralPath $path).Hash -ne $file.sha256){throw "V71 客户端文件变化：$path。请核对版本。"}
}
$target=Join-Path $out ("游城拓荒-V71-Windows便携版-{0:yyyyMMdd-HHmmss-fff}.zip" -f (Get-Date))
if(Test-Path -LiteralPath $target){throw '同名文件已经存在，请重试。'}
& "$PSScriptRoot\pack.ps1" -Base $live -Zip $zip -Target $target
$hash=(Get-FileHash -LiteralPath $target).Hash
[IO.File]::WriteAllText("$target.sha256","$hash  $([IO.Path]::GetFileName($target))")
Write-Host "打包完成。只需发送 ZIP。SHA256 $hash"
