param(
    [ValidatePattern('^[0-9A-Fa-f]{40}$')][string]$SigningThumbprint,
    [string]$Makensis = "${env:ProgramFiles(x86)}\NSIS\makensis.exe"
)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
    $desktop = @('desktop/target/release/opensocial.exe', 'desktop/target/release/opensocial-desktop.exe')
    $media = @('desktop/dist/runtime/bin/ffmpeg.exe', 'desktop/dist/runtime/bin/ffprobe.exe')
    $node = 'desktop/dist/runtime/bin/node.exe'
    $bootstrap = 'desktop/dist/WebView2Bootstrapper.exe'
    if (!(Test-Path -LiteralPath $bootstrap -PathType Leaf)) {
        Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrap
    }
    $microsoft = Get-AuthenticodeSignature $bootstrap
    if ($microsoft.Status -ne 'Valid' -or $microsoft.SignerCertificate.Subject -notmatch 'Microsoft Corporation') {
        throw 'Invalid WebView2 bootstrapper signature.'
    }

    foreach ($binary in ($desktop + $media + $node)) {
        $reader = [IO.BinaryReader]::new([IO.File]::OpenRead((Resolve-Path -LiteralPath $binary).Path))
        try {
            $reader.BaseStream.Position = 60
            $reader.BaseStream.Position = $reader.ReadUInt32()
            if ($reader.ReadUInt32() -ne 0x00004550 -or $reader.ReadUInt16() -ne 0x8664) {
                throw "Expected a Windows x64 PE binary: $binary"
            }
        } finally { $reader.Dispose() }
    }

    $arguments = @("/DVERSION=$version")
    $suffix = '-unsigned'
    if ($SigningThumbprint) {
        $certificate = Get-Item -LiteralPath "Cert:\CurrentUser\My\$SigningThumbprint"
        if (!$certificate.HasPrivateKey) { throw 'The signing certificate requires an available private key.' }
        $signTool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
            Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
        if (!$signTool) { throw 'Install the Windows SDK SignTool.' }
        $timestamp = 'http://timestamp.digicert.com'
        function Protect-Executable([string]$File) {
            & $signTool.FullName sign /sha1 $SigningThumbprint /fd SHA256 /tr $timestamp /td SHA256 $File
            if ($LASTEXITCODE -ne 0) { throw "Signing failed: $File" }
            & $signTool.FullName verify /pa /tw $File
            if ($LASTEXITCODE -ne 0) { throw "Signature or timestamp verification failed: $File" }
        }
        foreach ($file in ($desktop + $media)) { Protect-Executable $file }
        if ((Get-AuthenticodeSignature $node).Status -ne 'Valid') { Protect-Executable $node }
        $suffix = ''
        $arguments += @('/DSUFFIX=', "/DSIGNTOOL=$($signTool.FullName)",
            "/DTHUMBPRINT=$SigningThumbprint", "/DTIMESTAMP_URL=$timestamp")
    }
    & $Makensis @arguments desktop/install/windows.nsi
    if ($LASTEXITCODE -ne 0) { throw 'NSIS build failed.' }
    $output = "desktop/dist/OpenSocial-$version-windows-x64$suffix.exe"
    if (!(Test-Path -LiteralPath $output -PathType Leaf)) { throw 'Installer output is missing.' }
    if ($SigningThumbprint) { Protect-Executable $output }
    $hash = (Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $(Split-Path -Leaf $output)" | Set-Content -LiteralPath "$output.sha256" -Encoding ascii
} finally { Pop-Location }
