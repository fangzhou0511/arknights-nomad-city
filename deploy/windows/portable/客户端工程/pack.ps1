param([string]$Base, [string]$Zip, [string]$Target)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$outputDir = $Base
$source = Get-Item -LiteralPath $Zip
if ($source.PSIsContainer -or $source.Extension -ne '.zip' -or $source.BaseName -like '*-Windows客户端*') {
    throw '请指定可信的电脑版完整 ZIP。'
}
if (Test-Path -LiteralPath $Target) { throw '临时输出已存在。' }

# 白名单打包，绝不遍历正在使用的游戏目录或客户端资料目录。
$client = @('portable.id','游城拓荒.exe', '一键更新.cmd','update-game.ps1','客户端使用说明.txt','客户端更新日志.txt',
    '客户端组件/Microsoft.Web.WebView2.Core.dll', '客户端组件/Microsoft.Web.WebView2.WinForms.dll',
    '客户端组件/WebView2Loader.dll', '客户端组件/LICENSE.txt', '客户端组件/NOTICE.txt', '客户端组件/desktop.mjs', '客户端组件/saves.mjs')
$lengths = @{}
foreach ($name in $client) {
    $file = Get-Item -LiteralPath (Join-Path $base $name)
    if (!$file.Length -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "客户端文件无效：$name" }
    $lengths["游城拓荒/$name"] = $file.Length
}

$temp = Join-Path $outputDir ([IO.Path]::GetRandomFileName())
$game = [IO.Compression.ZipFile]::OpenRead($source.FullName)
try {
    $root = $game.Entries[0].FullName.Split('/')[0]
    if ($root -notmatch '^NomadCity-Portable-v\d+\.\d+\.\d+$') { throw '原包根目录不正确。' }
    $prefix = "$root/"
    $total = 0L
    foreach ($entry in $game.Entries) {
        $path = $entry.FullName
        $mode = ($entry.ExternalAttributes -shr 16) -band 0xF000
        if (!$path.StartsWith($prefix, [StringComparison]::Ordinal) -or
            $path -match '[\\:*?"<>|\x00-\x1F]|//|[. ](/|$)|/(\.data|backups?|saves?|存档|\.git)(/|$)' -or
            $path -match '\.(sqlite\d*|db|sql|bak|sav|save)([-./]|$)|/(con|prn|aux|nul|com\d|lpt\d)([./]|$)' -or
            ($entry.ExternalAttributes -band 0x400) -or $mode -notin 0,0x4000,0x8000) {
            throw "原包包含存档、链接或不安全的路径：$path"
        }
        $total += $entry.Length
        if ($total -gt 2GB) { throw '原包解压后超过 2 GB，请核对内容。' }
        if ($path -ceq $prefix) { continue }
        $dest = '游城拓荒/游戏文件/' + $path.Substring($prefix.Length)
        if ($lengths.ContainsKey($dest)) { throw "原包路径重复：$path" }
        $lengths[$dest] = $entry.Length
    }
    foreach ($required in 'portable-runtime.json','licenses/node.txt','launcher.mjs','node/node.exe','开始游戏.cmd','局域网联机.cmd',
            'apps/web/dist/index.html','apps/server/src/index.ts','node_modules/ws/package.json') {
        if (!$game.GetEntry($prefix + $required).Length) { throw "原包缺少 $required" }
    }

    $out = [IO.Compression.ZipFile]::Open($temp, [IO.Compression.ZipArchiveMode]::Create, [Text.Encoding]::UTF8)
    try {
        foreach ($name in $client) {
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($out, (Join-Path $base $name), "游城拓荒/$name")
        }
        foreach ($entry in $game.Entries) {
            if ($entry.FullName -ceq $prefix) { continue }
            $copy = $out.CreateEntry('游城拓荒/游戏文件/' + $entry.FullName.Substring($prefix.Length))
            $copy.LastWriteTime = $entry.LastWriteTime
            if ($entry.FullName.EndsWith('/')) { continue }
            $reader = $entry.Open()
            try {
                $writer = $copy.Open()
                try { $reader.CopyTo($writer) } finally { $writer.Dispose() }
            } finally { $reader.Dispose() }
        }
    } finally { $out.Dispose() }

    $check = [IO.Compression.ZipFile]::OpenRead($temp)
    try {
        if ($check.Entries.Count -ne $lengths.Count) { throw '成品文件数不符。' }
        foreach ($name in $lengths.Keys) {
            $item = $check.GetEntry($name)
            if (!$item -or $item.Length -ne $lengths[$name]) { throw "成品校验失败：$name" }
        }
    } finally { $check.Dispose() }
    [IO.File]::Move($temp, $target)
    Write-Host "已生成 $target（$($lengths.Count) 项）"
} finally {
    $game.Dispose()
    if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
}
