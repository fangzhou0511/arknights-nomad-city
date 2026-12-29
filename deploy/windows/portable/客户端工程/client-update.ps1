param([string]$Root, [switch]$Rollback, [switch]$AllowDowngrade)
$ErrorActionPreference = 'Stop'
$env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
Set-StrictMode -Version Latest
$interactive = [string]::IsNullOrWhiteSpace($Root)
$title = if ($Rollback) { '回退游城拓荒客户端' } else { '升级游城拓荒客户端' }

# Only these files may be installed or restored. Publish the entry point last.
$files = @(
    '客户端组件/Microsoft.Web.WebView2.Core.dll', '客户端组件/Microsoft.Web.WebView2.WinForms.dll',
    '客户端组件/WebView2Loader.dll', '客户端组件/LICENSE.txt', '客户端组件/NOTICE.txt',
    '客户端组件/desktop.mjs', '客户端组件/saves.mjs',
    '客户端使用说明.txt', '客户端更新日志.txt', '一键更新.cmd', 'update-game.ps1', '游城拓荒.exe'
)
$utf8 = [Text.UTF8Encoding]::new($false)

function Assert-ClientPath([string]$Path, [bool]$Directory) {
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.PSIsContainer -ne $Directory -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "文件类型异常或路径包含链接，已停止。$Path"
    }
}

function Get-ClientHash([string]$Path) {
    if (!(Test-Path -LiteralPath $Path)) { return '-' }
    Assert-ClientPath $Path $false
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

function Read-ClientSet([string]$Folder, [string]$Manifest, [bool]$AllowMissing) {
    Assert-ClientPath $Folder $true
    Assert-ClientPath "$Folder\客户端组件" $true
    Assert-ClientPath $Manifest $false
    if ((Get-Item -LiteralPath $Manifest).Length -gt 8192) { throw '校验清单过大。' }
    $hashes = @{}
    foreach ($line in [IO.File]::ReadAllLines($Manifest, [Text.Encoding]::UTF8)) {
        if ($line -cnotmatch '^([0-9A-F]{64}|-)  (.+)$') { throw '校验清单格式不正确。' }
        $name = $Matches[2]
        $hash = $Matches[1]
        if ($files -cnotcontains $name -or $hashes.ContainsKey($name)) { throw "清单路径无效或重复。$name" }
        if ($hash -eq '-' -and !$AllowMissing) { throw "文件缺失。$name" }
        $hashes[$name] = $hash
    }
    if ($hashes.Count -ne $files.Count) { throw '校验清单不完整。' }
    foreach ($name in $files) {
        if ((Get-ClientHash "$Folder\$name") -cne $hashes[$name]) { throw "文件校验失败。$name" }
    }
    return $hashes
}

function Save-ClientSet([string]$Snapshot) {
    [void][IO.Directory]::CreateDirectory("$Snapshot\原件\客户端组件")
    $lines = foreach ($name in $files) {
        $hash = Get-ClientHash "$Root\$name"
        if ($hash -ne '-') { [IO.File]::Copy("$Root\$name", "$Snapshot\原件\$name") }
        "$hash  $name"
    }
    [IO.File]::WriteAllLines("$Snapshot\清单.txt", [string[]]$lines, $utf8)
    return Read-ClientSet "$Snapshot\原件" "$Snapshot\清单.txt" $true
}

function Set-ClientFile([string]$Source, [string]$Name, [string]$Hash, [string]$Before, [string]$Work) {
    $dest = Join-Path $Root $Name
    if ($files -cnotcontains $Name) { throw '拒绝操作客户端以外的文件。' }
    Assert-ClientPath "$Root\客户端组件" $true
    if ((Get-ClientHash $dest) -cne $Before) { throw "目标文件已变化，请重新检查。$Name" }
    if ($Hash -ceq $Before) { return }
    $temp = Join-Path $Work ([Guid]::NewGuid().ToString('N') + '.tmp')
    if ($Hash -eq '-') {
        # This file was absent in the old release. Retain the displaced copy.
        [IO.File]::Move($dest, $temp)
        return
    }
    [IO.File]::Copy("$Source\$Name", $temp)
    if ((Get-ClientHash $temp) -cne $Hash) { throw "复制后校验失败。$Name" }
    if ($Before -eq '-') { [IO.File]::Move($temp, $dest) }
    else { [IO.File]::Replace($temp, $dest, [NullString]::Value) }
}

# Journal is published only after a complete, verified snapshot is on disk.
function Save-ChangeRecord([string]$Snapshot, [string]$From, [hashtable]$Expected) {
    $lines = foreach ($file in $files) { $Expected[$file] + '  ' + $file }
    [IO.File]::WriteAllLines("$Snapshot\目标.txt", [string[]]$lines, $utf8)
    $prior = '-'
    if (Test-Path -LiteralPath $firstRun) {
        $prior = [IO.File]::ReadAllText($firstRun,$utf8)
        if ($prior -cnotmatch '^升级前-[0-9]{8}-[0-9]{6}-[0-9]{3}-[a-f0-9]{8}$') { throw '首次启动记录异常，请保留备份。' }
    }
    $data = [string[]]@((Split-Path -Leaf $Snapshot), $From,
        (Get-ClientHash "$Snapshot\清单.txt"), (Get-ClientHash "$Snapshot\目标.txt"), $prior)
    $tmp = Join-Path $Snapshot '进行中.tmp'
    [IO.File]::WriteAllLines($tmp,$data,$utf8)
    $stream = [IO.File]::Open($tmp,'Open','ReadWrite','None')
    try { $stream.Flush($true) } finally { $stream.Dispose() }
    [IO.File]::Move($tmp,$pending)
}
function Restore-InterruptedChange {
    Assert-ClientPath $pending $false
    if ((Get-Item -LiteralPath $pending).Length -gt 1024) { throw '客户端更新记录过大。' }
    $lines = [IO.File]::ReadAllLines($pending,$utf8)
    $pattern = '^[0-9]{8}-[0-9]{6}-[0-9]{3}-[a-f0-9]{8}$'
    if ($lines.Count -notin 4,5 -or
        ($lines.Count -eq 5 -and $lines[4] -ne '-' -and $lines[4] -cnotmatch '^升级前-[0-9]{8}-[0-9]{6}-[0-9]{3}-[a-f0-9]{8}$') -or $lines[0] -cnotmatch '^(升级前|回退前)-' -or
        $lines[0].Substring(4) -cnotmatch $pattern -or
        ($lines[1] -ne '-' -and ($lines[1] -cnotmatch '^升级前-' -or $lines[1].Substring(4) -cnotmatch $pattern))) {
        throw '客户端更新记录异常，请保留备份。'
    }
    $dir = Join-Path $history $lines[0]
    Assert-ClientPath $dir $true
    if ((Get-ClientHash "$dir\清单.txt") -cne $lines[2] -or (Get-ClientHash "$dir\目标.txt") -cne $lines[3]) { throw '恢复清单已改变。' }
    $target = [IO.File]::ReadAllLines("$dir\目标.txt",$utf8)
    if ($target.Count -eq 10) { $script:files = @($files | Where-Object { $_ -notin '一键更新.cmd','update-game.ps1' }) }
    if ($target.Count -ne $files.Count) { throw '恢复清单不完整。' }
    $before = Read-ClientSet "$dir\原件" "$dir\清单.txt" $true
    $seen = @{}
    for ($n=0;$n -lt $files.Count;$n++) {
        $file=$files[$n]
        if ($target[$n] -cnotmatch '^([A-F0-9]{64}|-)  (.+)$' -or $Matches[2] -cne $file) { throw '恢复文件列表异常。' }
        $after=$Matches[1]
        $seen[$file]=Get-ClientHash "$Root\$file"
        if ($seen[$file] -cne $before[$file] -and $seen[$file] -cne $after) { throw "文件另有改动，保留现场。$file" }
    }
    foreach ($file in $files) { Set-ClientFile "$dir\原件" $file $before[$file] $seen[$file] $dir }
    foreach ($file in $files) { if ((Get-ClientHash "$Root\$file") -cne $before[$file]) { throw '中断恢复复核失败。' } }
    if ($lines[1] -ne '-') {
        $oldDir = Join-Path $history $lines[1]
        Assert-ClientPath $oldDir $true
        if (Test-Path -LiteralPath "$oldDir\已回退.txt") {
            Assert-ClientPath "$oldDir\已回退.txt" $false
            [IO.File]::Move("$oldDir\已回退.txt","$oldDir\可回退.txt")
        }
    }
    if (Test-Path -LiteralPath "$dir\可回退.txt") { [IO.File]::Move("$dir\可回退.txt","$dir\已撤销.txt") }
    if ($lines.Count -eq 5) {
        $marker = Join-Path $Root '.nomad-first-run'
        if (Test-Path -LiteralPath $marker) { Assert-ClientPath $marker $false }
        if ($lines[4] -eq '-') { [IO.File]::Delete($marker) }
        else { [IO.File]::WriteAllText($marker,$lines[4],$utf8) }
    }
    [IO.File]::Delete($pending)
    $message = '上次客户端更新意外中断，已恢复操作前状态。需要更新时请再次运行。'
    if ($interactive) { [void][Windows.Forms.MessageBox]::Show($message,$title) }
    Write-Host $message
}

function Invoke-ClientChange {
    Assert-ClientPath $Root $true
    $channel = Join-Path $Root 'portable.id'
    if (!(Test-Path -LiteralPath $channel -PathType Leaf)) { throw '仅能升级独立便携版，未更改原目录。' }
    Assert-ClientPath $channel $false
    if ([IO.File]::ReadAllText($channel).Trim() -cne 'nomad-city-windows-portable-v1') { throw '客户端发行系列不同，已停止。' }
    if (Test-Path -LiteralPath "$Root\游城拓荒.exe") { Assert-ClientPath "$Root\游城拓荒.exe" $false }
    elseif (Test-Path -LiteralPath "$Root\游戏文件" -PathType Container) { Assert-ClientPath "$Root\游戏文件" $true }
    elseif (!(Test-Path -LiteralPath "$Root\.nomad-game.pending")) { throw '请选择包含游戏文件的原安装目录。' }
    if (Test-Path -LiteralPath "$Root\客户端组件") { Assert-ClientPath "$Root\客户端组件" $true }
    $history = Join-Path $Root '客户端升级备份'
    if (Test-Path -LiteralPath $history) { Assert-ClientPath $history $true }
    $pending = Join-Path $Root '.nomad-client.pending'
    if (Test-Path -LiteralPath $pending) { Restore-InterruptedChange; return }
    if ($Rollback -and ((Test-Path -LiteralPath "$Root\.nomad-move.pending") -or (Test-Path -LiteralPath "$Root\.nomad-game.pending"))) { throw '请先修复本体并恢复未完成的迁移。' }
    $from = '-'
    if ($Rollback) {
        if (!(Test-Path -LiteralPath $history)) { throw '未找到客户端升级备份。' }
        $last = Get-ChildItem -LiteralPath $history -Directory -Force |
            Where-Object { $_.Name -cmatch '^升级前-[0-9]{8}-[0-9]{6}-[0-9]{3}-[a-f0-9]{8}$' -and
                !($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
                (Test-Path -LiteralPath (Join-Path $_.FullName '可回退.txt') -PathType Leaf) } |
            Sort-Object Name -Descending | Select-Object -First 1
        if (!$last) { throw '没有可回退的客户端版本。' }
        $source = Join-Path $last.FullName '原件'
        if (Test-Path -LiteralPath "$Root\.nomad-first-run") {
            Assert-ClientPath "$Root\.nomad-first-run" $false
            if ([IO.File]::ReadAllText("$Root\.nomad-first-run") -cne $last.Name) { throw '首次启动记录与回退点不一致，已保留现场。' }
        }
        $ticket = Join-Path $last.FullName '可回退.txt'
        Assert-ClientPath $ticket $false
        $from = $last.Name
        $manifest = Join-Path $last.FullName '清单.txt'
        Assert-ClientPath $manifest $false
        if ((Get-Item -LiteralPath $manifest).Length -lt 8192 -and [IO.File]::ReadAllLines($manifest,$utf8).Count -eq 10) {
            $script:files = @($files | Where-Object { $_ -notin '一键更新.cmd','update-game.ps1' })
        }
        $expected = Read-ClientSet $source $manifest $true
        if ($expected['游城拓荒.exe'] -eq '-') { throw '原本体缺失，无法回退到缺失状态。' }
        $label = '回退前'
    } else {
        $source = Join-Path $PSScriptRoot '载荷'
        if ($Root -eq $source -or $Root -eq $PSScriptRoot) { throw '请选择原来安装游戏的目录，不能选择更新包本身。' }
        $expected = Read-ClientSet $source "$PSScriptRoot\SHA256.txt" $false
        $label = '升级前'
    }
    if (!$Rollback -and !@($files | Where-Object { (Get-ClientHash "$Root\$_") -cne $expected[$_] }).Count) {
        $message='已安装完全相同的客户端，无需升级，未新增回退点。'
        if ($interactive) { [void][Windows.Forms.MessageBox]::Show($message,$title) }
        Write-Host $message
        return
    }
    $current = $null
    try { $current = [Reflection.AssemblyName]::GetAssemblyName("$Root\游城拓荒.exe").Version } catch {}
    $version = [Reflection.AssemblyName]::GetAssemblyName("$source\游城拓荒.exe").Version
    $kind = if ($Rollback) { '回退' } elseif (!$current) { '缺件修复' } elseif ($version -lt $current) { '降级' } elseif ($version -eq $current) { '同版修复' } else { '升级' }
    $description = "$kind  $(if($current){$current}else{'缺失或损坏'}) → $version"
    Write-Host $description
    if ($kind -eq '降级' -and !$AllowDowngrade) {
        if (!$interactive) { throw '降级必须明确指定 -AllowDowngrade。' }
        if ([Windows.Forms.MessageBox]::Show("旧版可能无法读取新资料。确认降级吗？ $description",$title,'YesNo','Warning','Button2') -ne 'Yes') { return }
    }
    if ($interactive) {
        $prompt = "目标目录  $Root^n$description^n^n请确认更新包来源可信。仅替换客户端文件，游戏和玩家资料保持原位。^n^n确认继续吗？".Replace('^n', [Environment]::NewLine)
        if ([Windows.Forms.MessageBox]::Show($prompt, $title, 'OKCancel', 'Question', 'Button2') -ne 'OK') { return }
    }
    $firstRun=Join-Path $Root '.nomad-first-run'
    if (Test-Path -LiteralPath $firstRun) { Assert-ClientPath $firstRun $false }
    $snapshot = Join-Path $history ($label + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8))
    if (Test-Path -LiteralPath $snapshot) { throw '备份目录已存在。' }
    $before = Save-ClientSet $snapshot
    [void][IO.Directory]::CreateDirectory("$Root\客户端组件")
    $done = [Collections.Generic.Stack[string]]::new()
    Save-ChangeRecord $snapshot $from $expected
    if (!$Rollback) {
        $ticket = Join-Path $snapshot '可回退.txt'
        [IO.File]::WriteAllText($ticket, '请使用小包中的升级客户端.cmd -Rollback。', $utf8)
    }
    try {
        foreach ($name in $files) {
            Set-ClientFile $source $name $expected[$name] $before[$name] $snapshot
            if ($expected[$name] -cne $before[$name]) { $done.Push($name) }
        }
        foreach ($name in $files) {
            if ((Get-ClientHash "$Root\$name") -cne $expected[$name]) { throw "安装后校验失败。$name" }
        }
        if (!$Rollback) {
            [IO.File]::WriteAllText($firstRun,(Split-Path -Leaf $snapshot),$utf8)
        } else { [IO.File]::Delete($firstRun) }
        if ($Rollback) { [IO.File]::Move($ticket, (Join-Path $last.FullName '已回退.txt')) }
        [IO.File]::Delete($pending)
    } catch {
        $reason = $_.Exception.Message
        $failed = @()
        while ($done.Count) {
            $name = $done.Pop()
            try { Set-ClientFile "$snapshot\原件" $name $before[$name] $expected[$name] $snapshot }
            catch { $failed += $name }
        }
        if ($failed.Count) { throw "自动回退未完成。请保留 $snapshot 并检查 $($failed -join '、')。$reason" }
        Restore-InterruptedChange
        throw "操作未完成，已还原本次更改。$reason"
    }
    $message = "$title 完成。备份已保存到 $snapshot 。首次启动失败时可运行独立包内的回退客户端.cmd。"
    if ($interactive) { [void][Windows.Forms.MessageBox]::Show($message, $title) }
    Write-Host $message
}

if ($interactive) {
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object Windows.Forms.FolderBrowserDialog
    try {
        $dialog.Description = '选择原安装目录（包含游戏文件的文件夹）'
        $dialog.ShowNewFolderButton = $false
        if ($dialog.ShowDialog() -ne 'OK') { return }
        $Root = $dialog.SelectedPath
    } finally { $dialog.Dispose() }
}
$Root = (Get-Item -LiteralPath $Root -Force).FullName
$mutex = [Threading.Mutex]::new($false, 'Local\NomadCity.Portable.3000')
$locked = $false
try {
    try { $locked = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { throw '请先关闭游城拓荒客户端，并等待其他更新完成。' }
    Invoke-ClientChange
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
