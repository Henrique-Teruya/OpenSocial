param([string]$Installer)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$dir = Join-Path $env:LOCALAPPDATA 'Programs\OpenSocial'
$cli = Join-Path $dir 'opensocial.exe'
$desktop = Join-Path $dir 'opensocial-desktop.exe'
$node = Join-Path $dir 'runtime\bin\node.exe'
if (!$Installer) {
    $version = (Get-Content "$root/package.json" -Raw | ConvertFrom-Json).version
    $Installer = "$root/desktop/dist/OpenSocial-$version-windows-x64-unsigned.exe"
}
$Installer = (Resolve-Path -LiteralPath $Installer).Path
if (Test-Path -LiteralPath $dir) {
    throw 'Run the automated test from a clean Windows user account.'
}

$testRoot = Join-Path $env:TEMP ("OpenSocial smoke " + [char]0xe9 + ' ' + [guid]::NewGuid())
$originalHome = $env:OPENSOCIAL_DESKTOP_HOME
$originalWebView = $env:WEBVIEW2_USER_DATA_FOLDER
$originalPath = $env:Path
$env:OPENSOCIAL_DESKTOP_HOME = Join-Path $testRoot 'profile'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $testRoot 'webview'
$registry = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
$raw = [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames
$before = $registry.GetValue('Path', $null, $raw)
$beforeKind = if ($null -ne $before) { $registry.GetValueKind('Path') }
$installed = $false

function Run-Setup([string]$Executable) {
    $process = Start-Process -FilePath $Executable -ArgumentList '/S' -Wait -PassThru
    if ($process.ExitCode -ne 0) {
        throw "Setup exited with $($process.ExitCode): $Executable"
    }
}

function Assert-Path {
    $after = $registry.GetValue('Path', $null, $raw)
    if (@($after.Split(';') | Where-Object { $_ -ieq $dir }).Count -ne 1) {
        throw 'Expected exactly one OpenSocial entry in the user PATH.'
    }
    if ($null -ne $before -and $after -cne "$before;$dir") {
        throw 'The installer changed existing PATH entries.'
    }
    if ($beforeKind -and $registry.GetValueKind('Path') -ne $beforeKind) {
        throw 'The installer changed the registry type of the user PATH.'
    }
}

try {
    Write-Output 'Installing the candidate.'
    Run-Setup $Installer
    $installed = $true
    Assert-Path
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = "$userPath;$originalPath"
    $resolved = (Get-Command opensocial.exe -CommandType Application).Source
    if ($resolved -ine $cli) { throw 'The installed CLI was not resolved from PATH.' }
    & "$env:SystemRoot\System32\cmd.exe" /d /c opensocial.exe --help
    if ($LASTEXITCODE -ne 0) { throw 'The CLI failed in Command Prompt.' }
    $env:OPENSOCIAL_TEST_CLI = $resolved
    Push-Location $root
    try {
        Write-Output 'Checking the installed runtime and launcher.'
        & $node desktop/smoke.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Installed runtime checks failed.' }
    } finally { Pop-Location }

    Write-Output 'Opening the native WebView2 window.'
    $gui = Start-Process -FilePath $desktop -PassThru
    try {
        $ready = $false
        foreach ($attempt in 1..60) {
            $gui.Refresh()
            if ($gui.HasExited) { throw "Desktop exited before opening its window: $($gui.ExitCode)" }
            if ($gui.MainWindowTitle -like 'OpenSocial*') {
                $webview = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe' AND ParentProcessId=$($gui.Id)"
                if ($webview) { $ready = $true; break }
            }
            Start-Sleep -Seconds 1
        }
        if (!$ready) { throw 'The installed WebView2 window did not open.' }
        & $cli profile local
        if ($LASTEXITCODE -ne 0) { throw 'The CLI failed to select the local profile.' }
        $service = & $cli service start | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0 -or !$service.running) { throw 'The isolated service did not start.' }
        Write-Output 'Updating while the window and service are running.'
        Run-Setup $Installer
        Assert-Path
        if (!$gui.WaitForExit(20000)) { throw 'The update left the previous window open.' }
        $status = & $cli service status | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0 -or $status.running -or $status.origin -ne $service.origin) {
            throw 'The update did not stop the service and preserve its profile.'
        }
    } finally {
        if (!$gui.HasExited) {
            Start-Process -FilePath $desktop -ArgumentList '--quit' -Wait
        }
        if (Test-Path -LiteralPath $cli) { & $cli service stop }
    }

    Write-Output 'Uninstalling and verifying that the profile is retained.'
    Run-Setup (Join-Path $dir 'Uninstall.exe')
    $installed = $false
    if ((Test-Path -LiteralPath $cli) -or (Test-Path -LiteralPath "$dir/runtime")) {
        throw 'The uninstaller left program files behind.'
    }
    $after = $registry.GetValue('Path', $null, $raw)
    if ($null -eq $before) {
        if ($after) { throw 'The uninstaller left an unexpected user PATH.' }
    } elseif ($after -cne $before -or $registry.GetValueKind('Path') -ne $beforeKind) {
        throw 'The uninstaller did not restore the original user PATH.'
    }
    Run-Setup $Installer
    $installed = $true
    $profile = & $cli profile show | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$profile.selected -or $profile.origin -ne $service.origin -or
        !(Test-Path -LiteralPath "$env:OPENSOCIAL_DESKTOP_HOME/local/postgres" -PathType Container)) {
        throw 'Reinstallation did not retain the local database and profile.'
    }
    Write-Output 'Installed CLI and runtime, native window, update, uninstall and reinstall verified.'
} finally {
    if ($installed -and (Test-Path -LiteralPath "$dir/Uninstall.exe")) {
        Run-Setup "$dir/Uninstall.exe"
    }
    $registry.Dispose()
    $env:OPENSOCIAL_TEST_CLI = $null
    $env:OPENSOCIAL_DESKTOP_HOME = $originalHome
    $env:WEBVIEW2_USER_DATA_FOLDER = $originalWebView
    $env:Path = $originalPath
    if (Test-Path -LiteralPath $testRoot) { Remove-Item -LiteralPath $testRoot -Recurse -Force }
}
