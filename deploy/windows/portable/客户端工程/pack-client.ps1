param([string]$Base,[string]$Zip)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem,System.IO.Compression
$out = $Base
$ver = [Reflection.AssemblyName]::GetAssemblyName((Join-Path $Base '游城拓荒.exe')).Version.ToString(3)
if (Test-Path -LiteralPath $Zip) {throw '临时输出已存在。'}
$payload = @('游城拓荒.exe','一键更新.cmd','update-game.ps1','客户端使用说明.txt','客户端更新日志.txt',
    '客户端组件/Microsoft.Web.WebView2.Core.dll','客户端组件/Microsoft.Web.WebView2.WinForms.dll',
    '客户端组件/WebView2Loader.dll','客户端组件/LICENSE.txt','客户端组件/NOTICE.txt','客户端组件/desktop.mjs','客户端组件/saves.mjs')
$prefix = "游城拓荒客户端升级-$ver/"
$tmp = Join-Path $out ([IO.Path]::GetRandomFileName())
try {
    $archive=[IO.Compression.ZipFile]::Open($tmp,[IO.Compression.ZipArchiveMode]::Create,[Text.Encoding]::UTF8)
    try {
        foreach($name in 'client-update.ps1','升级客户端.cmd','回退客户端.cmd'){
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $PSScriptRoot $name),$prefix+$name)
        }
        $lines=foreach($file in $payload){
            $item=Get-Item -LiteralPath (Join-Path $base $file)
            if(!$item.Length -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "文件异常 $file"}
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$item.FullName,$prefix+'载荷/'+$file)
            (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash + '  ' + $file
        }
        $writer=[IO.StreamWriter]::new($archive.CreateEntry($prefix+'SHA256.txt').Open(),[Text.UTF8Encoding]::new($false))
        try {foreach($line in $lines){$writer.WriteLine($line)}} finally {$writer.Dispose()}
    } finally {$archive.Dispose()}
    [IO.File]::Move($tmp,$zip)
    Get-Item -LiteralPath $zip | Select-Object FullName,Length
} finally {if([IO.File]::Exists($tmp)){[IO.File]::Delete($tmp)}}
