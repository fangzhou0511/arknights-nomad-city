param([Parameter(Mandatory=$true)][string]$Base,[Parameter(Mandatory=$true)][string]$Upgrade)
$ErrorActionPreference='Stop'
$env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ClientWindowTest {
    delegate bool Visit(IntPtr w,IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w,out uint id);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr w,System.Text.StringBuilder buf,int size);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w,int msg,IntPtr wp,IntPtr lp);
    public static IntPtr Find(uint pid){
        var handle=IntPtr.Zero;
        EnumWindows(delegate(IntPtr w, IntPtr unused){
            uint owner; GetWindowThreadProcessId(w,out owner);
            if(owner==pid){
                var title=new System.Text.StringBuilder(256);
                GetWindowText(w,title,256);
                if(title.ToString().StartsWith("游城拓荒")){handle=w;return false;}
            }
            return true;
        },IntPtr.Zero);
        return handle;
    }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, [Out] int[] rect);
    public static string Bounds(IntPtr hwnd){
        var r=new int[4];
        if(!GetWindowRect(hwnd,r)||r[2]<=r[0]||r[3]<=r[1])throw new Exception("window unavailable");
        return String.Join(",",r);
    }
}
"@
function Test-PortInUse {
    $socket=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,3000)
    try{$socket.Start();return $false}catch{return $true}finally{$socket.Stop()}
}
function Invoke-ClientPackage([switch]$Undo){
    $argList=@('-NoProfile','-ExecutionPolicy','Bypass','-File',$installer,'-Root',$trial)
    if($Undo){$argList+='-Rollback'}
    & powershell.exe @argList
    if($LASTEXITCODE){throw 'update failed'}
}
function Invoke-ClientLaunch([string]$zoom,[bool]$first){
    if(Test-PortInUse){throw '请先退出游戏并释放端口 3000'}
    $p=Start-Process -FilePath "$trial/游城拓荒.exe" -WorkingDirectory $trial -WindowStyle Hidden -PassThru
    try{
        $ready=$false
        for($i=0;$i -lt 120 -and !$p.HasExited;$i++){
            Start-Sleep -Milliseconds 300
            $p.Refresh()
            if([ClientWindowTest]::Find($p.Id) -eq [IntPtr]::Zero -or (Test-Path -LiteralPath "$trial/.nomad-first-run")){continue}
            try{
                $web=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/' -TimeoutSec 2
                if($web.StatusCode -eq 200){$ready=$true;break}
            }catch{}
        }
        if(!$ready){throw 'client startup failed'}
        Start-Sleep -Milliseconds 1600
        $p.Refresh()
        $bounds=[ClientWindowTest]::Bounds([ClientWindowTest]::Find($p.Id))
        if(!$first -and $bounds -ne $script:expectedBounds){throw "window mismatch $bounds / $script:expectedBounds"}
        $script:expectedBounds=$bounds
        $ports=@([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
            Where-Object { $_.Port -eq 3000 })
        if ($ports.Count -ne 1 -or $ports[0].Address.ToString() -ne '127.0.0.1') { throw 'Unexpected listening interface' }
        Write-Host "PASS startup loopback-only zoom=$zoom bounds=$bounds"
    }catch{Write-Host $_.Exception.Message;throw}finally{
        if(!$p.HasExited){
            $p.Refresh()
            $hwnd=[ClientWindowTest]::Find($p.Id)
            if($hwnd -eq [IntPtr]::Zero){throw "game window missing $($p.MainWindowTitle)"}
            if(![ClientWindowTest]::PostMessage($hwnd,16,[IntPtr]::Zero,[IntPtr]::Zero) -or !$p.WaitForExit(18000)){throw 'close failed'}
        }
    }
    if($p.ExitCode -ne 0 -or (Test-PortInUse) -or (Test-Path "$profileDir/.desktop-session")){throw 'unclean shutdown'}
    $saved=[IO.File]::ReadAllText("$profileDir/window-placement.txt").Trim()
    if(!$first -and $script:placement -ne $saved){throw "placement changed $saved"}
    $script:placement=$saved
    $keys=@(Get-ChildItem -LiteralPath $profileDir -Filter 'board-zoom-*.txt')
    if($keys.Count -ne 1 -or [IO.File]::ReadAllText($keys[0].FullName).Trim() -ne $zoom){throw 'display zoom'}
    $script:displayKey=$keys[0].FullName
    Write-Host "PASS clean exit / port 3000 free / placement $saved / screen zoom $zoom"
}
$stage = [IO.Path]::GetFullPath("$PSScriptRoot\..\..\..\..\..\.data\package-$([guid]::NewGuid().ToString('N').Substring(0,10))")
[void][IO.Directory]::CreateDirectory("$stage\temp")
$env:TEMP = $env:TMP = "$stage\temp"
$env:WEBVIEW2_USER_DATA_FOLDER = $null
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $null
$env:NODE_OPTIONS = $null
Write-Host "隔离成品目录 $stage"
[IO.Compression.ZipFile]::ExtractToDirectory((Get-Item -LiteralPath $Base).FullName,"$stage/base")
[IO.Compression.ZipFile]::ExtractToDirectory((Get-Item -LiteralPath $Upgrade).FullName,"$stage/new")
$trial="$stage/base/游城拓荒"
$profileDir="$trial/客户端数据"

# Verify a competing service is neither contacted nor killed before any SQLite write.
$listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,3000)
try {
    $listener.ExclusiveAddressUse=$true
    $listener.Start()
    $info=New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName="$trial/游戏文件/node/node.exe"
    $info.WorkingDirectory="$trial/游戏文件"
    $info.Arguments='"'+$trial+'/客户端组件/desktop.mjs"'
    $info.UseShellExecute=$false
    $info.CreateNoWindow=$true
    $info.RedirectStandardError=$true
    $service=[Diagnostics.Process]::Start($info)
    try {
        if (!$service.WaitForExit(10000)) { $service.Kill(); throw 'Unexpected listener takeover.' }
        if ($service.ExitCode -eq 0 -or $service.StandardError.ReadToEnd() -notmatch 'EADDRINUSE' -or
            $listener.Pending() -or (Test-Path -LiteralPath "$trial/游戏文件/.data")) {
            throw 'The desktop service did not reject the occupied port safely.'
        }
    } finally { $service.Dispose() }
    Write-Host 'PASS busy port refused before connecting or creating SQLite'
} finally { $listener.Stop() }

$installer=(Get-Item "$stage/new/*/client-update.ps1").FullName
$manifest=Join-Path (Split-Path $installer) 'SHA256.txt'
# Simulate an earlier payload and exercise the same-version repair path.
[IO.File]::AppendAllText("$trial/客户端使用说明.txt", "before upgrade")
$prior=@{}
foreach($line in Get-Content -LiteralPath $manifest -Encoding UTF8){
    if(!$line){continue}
    $name=$line.Substring(66)
    $prior[$name]=(Get-FileHash -LiteralPath "$trial/$name").Hash
}
if($prior.Count -ne 12){throw 'base set'}
Invoke-ClientPackage
if(!(Test-Path "$trial/.nomad-first-run")){throw 'missing first-run marker'}
New-Item -ItemType Directory -Path $profileDir -Force|Out-Null
[IO.File]::WriteAllText("$profileDir/window-mode.txt",'0')
[IO.File]::WriteAllText("$profileDir/window-placement.txt",'36,42,1460,880,0,0')
[IO.File]::WriteAllText("$profileDir/board-zoom.txt",'1')
Invoke-ClientLaunch '1' $true
if($placement -notmatch ',0,0$'){throw 'expected normal window'}
foreach($zoom in '5','0'){
    [IO.File]::WriteAllText($displayKey,$zoom)
    Invoke-ClientLaunch $zoom $false
}
Invoke-ClientPackage -Undo
foreach($name in $prior.Keys){
    if((Get-FileHash -LiteralPath "$trial/$name").Hash -ne $prior[$name]){throw "rollback failed $name"}
}
Write-Host 'PASS rollback 12 original hashes'
