param([string]$Sdk)
$ErrorActionPreference = 'Stop'
# A package runner may inherit the module search path of PowerShell 7.
if ($PSVersionTable.PSEdition -eq 'Desktop') {
    $env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression

$data = [IO.Path]::GetFullPath("$PSScriptRoot\..\..\..\.data")
$package = "$data\releases\nomad-city-windows.zip"
$output = "$data\releases\nomad-city-windows-native.zip"
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw 'Windows x64 with .NET Framework 4.8 is required.'
}
if (!(Test-Path -LiteralPath $package -PathType Leaf)) {
    throw 'Build the Windows runtime first with pnpm package:windows.'
}
$version = '1.0.4402.50'
$name = "microsoft.web.webview2.$version.nupkg"
$expected = 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
$build = New-Item -ItemType Directory -Path "$data\native-$([guid]::NewGuid().ToString('N'))"
$oldTemp = $env:TEMP
$oldTmp = $env:TMP
try {
    $env:TEMP = $env:TMP = $build.FullName
    if (!$Sdk) {
        $Sdk = "$build\$name"
        try {
            Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/$name" -OutFile $Sdk
        } catch {
            throw "Unable to download WebView2 SDK. Supply -Sdk <path to $name> for offline builds."
        }
    }
    if (!(Test-Path -LiteralPath $Sdk -PathType Leaf)) { throw "Expected -Sdk <path to $name>." }
    $Sdk = (Resolve-Path -LiteralPath $Sdk).ProviderPath
    if ((Get-FileHash -LiteralPath $Sdk -Algorithm SHA256).Hash -ne $expected) {
        throw "WebView2 SDK checksum mismatch. Expected $name with SHA256 $expected."
    }
    $files = [ordered]@{
        'lib/net462/Microsoft.Web.WebView2.Core.dll' = 'Microsoft.Web.WebView2.Core.dll'
        'lib/net462/Microsoft.Web.WebView2.WinForms.dll' = 'Microsoft.Web.WebView2.WinForms.dll'
        'build/native/x64/WebView2Loader.dll' = 'WebView2Loader.dll'
        'LICENSE.txt' = 'licenses/WebView2-LICENSE.txt'
        'NOTICE.txt' = 'licenses/WebView2-NOTICE.txt'
    }
    New-Item -ItemType Directory -Path "$build\licenses" | Out-Null
    $archive = [IO.Compression.ZipFile]::OpenRead($Sdk)
    try {
        foreach ($entry in $files.Keys) {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.GetEntry($entry), "$build\$($files[$entry])")
        }
    } finally { $archive.Dispose() }

    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /warnaserror+ `
        "/out:$build\NomadCity.exe" "/win32manifest:$PSScriptRoot\app.manifest" `
        /r:System.Windows.Forms.dll /r:System.Drawing.dll `
        "/r:$build\Microsoft.Web.WebView2.Core.dll" "/r:$build\Microsoft.Web.WebView2.WinForms.dll" `
        "$PSScriptRoot\Program.cs" "$PSScriptRoot\LocalServer.cs"
    if ($LASTEXITCODE) { throw 'Native client compilation failed.' }
    Copy-Item -LiteralPath "$PSScriptRoot\native.mjs" -Destination $build

    # Add the native files to a copy. Never rebuild the zip from a played installation.
    $temporary = "$build\native.zip"
    Copy-Item -LiteralPath $package -Destination $temporary
    $archive = [IO.Compression.ZipFile]::Open($temporary, [IO.Compression.ZipArchiveMode]::Update)
    try {
        $paths = $archive.Entries | ForEach-Object { $_.FullName.Replace('\', '/') }
        foreach ($required in 'launcher.mjs','start-client.cmd','apps/web/dist/index.html','apps/server/src/index.ts','node_modules/ws/package.json') {
            if ($required -notin $paths) { throw "Missing $required. Rebuild with pnpm package:windows." }
        }
        foreach ($file in @($files.Values) + 'NomadCity.exe' + 'native.mjs') {
            if ($file -in $paths) { throw "Unexpected duplicate $file in the runtime." }
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, "$build\$file", $file) | Out-Null
        }
    } finally { $archive.Dispose() }
    Move-Item -LiteralPath $temporary -Destination $output -Force
    $hash = (Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText("$output.sha256", "$hash  $([IO.Path]::GetFileName($output))`n")
    Write-Output "$output`nSHA256 $hash"
} finally {
    $env:TEMP = $oldTemp
    $env:TMP = $oldTmp
    if ($build.Parent.FullName -eq $data -and $build.Name -match '^native-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $build.FullName -Recurse -Force
    }
}
