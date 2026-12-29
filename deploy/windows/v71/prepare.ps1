param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules;$env:PSModulePath"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$release=[IO.Path]::GetFullPath("$PSScriptRoot\..\..\..\.data\releases")
$tools=Join-Path $Directory '工具'
$game="$release\nomad-city-windows-game.zip"
$version=(Get-Content -LiteralPath "$PSScriptRoot\..\..\..\package.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') {throw '项目版本无效。'}
$manifest=@{version=$version;game=(Get-FileHash -LiteralPath $game).Hash; files=@()}
$archive=[IO.Compression.ZipFile]::OpenRead("$release\nomad-city-windows-full.zip")
try{
    $reader=[IO.StreamReader]::new($archive.GetEntry('游城拓荒/游戏文件/portable-runtime.json').Open())
    try{$built=$reader.ReadToEnd() | ConvertFrom-Json}finally{$reader.Dispose()}
    if ($built.version -cne $version) {throw '完整包与项目版本不一致，请重新构建。'}
    foreach($entry in $archive.Entries){
        if($entry.FullName -notmatch '^游城拓荒/((客户端组件/)?[^/]+)$'){continue}
        $name=$Matches[1]
        $stream=$entry.Open()
        try{$manifest.files+=@{name=$name;sha256=(Get-FileHash -InputStream $stream).Hash}}finally{$stream.Dispose()}
    }
    if($manifest.files.Count -ne 13 -or !$archive.GetEntry('游城拓荒/游戏文件/portable-runtime.json')){throw '完整版结构不符。'}
}finally{$archive.Dispose()}
[void][IO.Directory]::CreateDirectory($tools)
[IO.File]::WriteAllText("$tools\v71.json",($manifest|ConvertTo-Json -Depth 4))
Copy-Item -LiteralPath "$PSScriptRoot\一键打包.cmd" -Destination $Directory
Copy-Item -LiteralPath "$PSScriptRoot\one-click.ps1" -Destination $tools
Copy-Item -LiteralPath "$PSScriptRoot\..\portable\客户端工程\pack.ps1" -Destination $tools
