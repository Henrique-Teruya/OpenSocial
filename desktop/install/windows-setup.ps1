param(
    [Parameter(Mandatory = $true)][ValidateSet('Install', 'Uninstall')][string]$Action,
    [Parameter(Mandatory = $true)][string]$Directory,
    [string]$Stage
)

$ErrorActionPreference = 'Stop'
$Directory = [IO.Path]::GetFullPath($Directory)
$expected = Join-Path $env:LOCALAPPDATA 'Programs\OpenSocial'
if ($Directory -ine $expected) { throw 'Diretório de instalação inválido.' }
$backup = "$Directory.previous"
$environment = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
$setup = [Microsoft.Win32.RegistryKey]::OpenBaseKey('CurrentUser', 'Registry32').CreateSubKey(
    'Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenSocial'
)
$raw = [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames
$oldPath = $environment.GetValue('Path', $null, $raw)
$oldKind = if ($null -eq $oldPath) { 'ExpandString' } else { $environment.GetValueKind('Path') }

function Test-Installation([string]$Folder) {
    return (Test-Path -LiteralPath (Join-Path $Folder 'opensocial.exe') -PathType Leaf) -and
        (Test-Path -LiteralPath (Join-Path $Folder 'Uninstall.exe') -PathType Leaf)
}

function Update-UserPath([bool]$Install) {
    $ownsPath = $setup.GetValue('PathAdded', 0) -eq 1
    $parts = @()
    if ($null -ne $oldPath) { $parts = $oldPath.Split(';') }
    $found = $false
    $saved = @(foreach ($part in $parts) {
        if ($part.Trim().Trim('"').TrimEnd([char[]]'\/') -ieq $Directory) {
            $found = $true
            if (!$Install -and $ownsPath) { continue }
        }
        $part
    })
    if ($Install -and !$found) {
        $environment.SetValue('Path', ($saved + $Directory -join ';'), $oldKind)
        $setup.SetValue('PathAdded', 1, 'DWord')
    } elseif (!$Install -and $ownsPath -and $found) {
        $environment.SetValue('Path', ($saved -join ';'), $oldKind)
    }
}

function Stop-OpenSocial {
    $app = Join-Path $Directory 'opensocial-desktop.exe'
    $gui = @(Get-Process -Name 'opensocial-desktop' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -ieq $app })
    if (Test-Path -LiteralPath $app -PathType Leaf) {
        $close = Start-Process -FilePath $app -ArgumentList '--quit' -PassThru
        if (!$close.WaitForExit(20000) -or $close.ExitCode -ne 0) { throw 'Falha ao fechar a janela.' }
        foreach ($process in $gui) {
            if (!$process.WaitForExit(20000)) { throw 'A janela do OpenSocial continua aberta.' }
        }
    }
    $cli = Join-Path $Directory 'opensocial.exe'
    if (Test-Path -LiteralPath $cli -PathType Leaf) {
        & $cli service stop
        if ($LASTEXITCODE -ne 0) { throw 'Falha ao encerrar o serviço do OpenSocial.' }
    }
}

try {
    if ($Action -eq 'Uninstall') {
        Stop-OpenSocial
        Update-UserPath $false
        exit 0
    }

    if (!(Test-Installation $Stage)) { throw 'Pacote incompleto.' }
    if ((Test-Path -LiteralPath $Directory) -and !(Test-Installation $Directory)) {
        throw 'O diretório de instalação já contém outros arquivos.'
    }
    if (Test-Path -LiteralPath $backup) {
        if (!(Test-Installation $backup)) { throw 'Diretório de recuperação inválido.' }
        if (!(Test-Path -LiteralPath $Directory)) {
            [IO.Directory]::Move($backup, $Directory)
        }
    }
    Stop-OpenSocial
    if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Recurse -Force }
    $hadInstallation = Test-Path -LiteralPath $Directory
    if ($hadInstallation) { [IO.Directory]::Move($Directory, $backup) }
    $promoted = $false
    try {
        [IO.Directory]::Move($Stage, $Directory)
        $promoted = $true
        Update-UserPath $true
    } catch {
        if ($promoted) { [IO.Directory]::Move($Directory, $Stage) }
        if ($hadInstallation) { [IO.Directory]::Move($backup, $Directory) }
        if ($null -eq $oldPath) {
            $environment.DeleteValue('Path', $false)
        } else {
            $environment.SetValue('Path', $oldPath, $oldKind)
        }
        throw
    }
    if ($hadInstallation) {
        Remove-Item -LiteralPath $backup -Recurse -Force -ErrorAction SilentlyContinue
    }
} finally {
    $setup.Dispose()
    $environment.Dispose()
}
