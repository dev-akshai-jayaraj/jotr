<#
.SYNOPSIS
  Builds the Microsoft Store MSIX package for Jotr.

.DESCRIPTION
  1. Builds the release app (tauri build --no-bundle).
  2. Stages jotr.exe, the tile images and AppxManifest.xml (identity from identity.json,
     version from src-tauri/tauri.conf.json).
  3. Generates resources.pri and packs the .msix with the Windows SDK.

  The Store package is left unsigned: Microsoft signs it when you upload it to Partner Center.
  Output: src-tauri\target\msix\Jotr_<version>_x64.msix

.PARAMETER Test
  Builds a self-signed copy you can install on this PC to try the packaged app
  (Jotr_<version>_x64_test.msix). Works before identity.json is filled in.
  Never upload the test package.

.PARAMETER SkipBuild
  Reuses the existing src-tauri\target\release\jotr.exe.

.EXAMPLE
  npm run build:msix
  npm run build:msix:test
#>
param(
  [switch]$Test,
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$root = (Resolve-Path (Join-Path $here '..\..')).Path
$out = Join-Path $root 'src-tauri\target\msix'
$stage = Join-Path $out 'stage'

function Fail([string]$message) { Write-Host "`n$message" -ForegroundColor Red; exit 1 }

# ---- identity and version --------------------------------------------------------
$id = Get-Content (Join-Path $here 'identity.json') -Raw | ConvertFrom-Json
$placeholder = ($id.IdentityName + $id.Publisher + $id.PublisherDisplayName) -match 'REPLACE_WITH'
if ($placeholder -and -not $Test) {
  Fail ("store\msix\identity.json still has placeholder values.`n" +
    "Copy Package/Identity/Name, Package/Identity/Publisher and Package/Properties/PublisherDisplayName from`n" +
    "Partner Center > Jotr > Product management > Product identity, then run this again.")
}
if ($placeholder) {
  $id = [pscustomobject]@{ IdentityName = 'ProbablyFineLabs.Jotr.Test'; Publisher = 'CN=Jotr Test'; PublisherDisplayName = 'Probably Fine Labs' }
}

$conf = Get-Content (Join-Path $root 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json
if ($conf.version -notmatch '^\d+\.\d+\.\d+$') { Fail "tauri.conf.json version '$($conf.version)' must look like 1.2.3." }
$version = "$($conf.version).0"   # the Store requires the 4th number to be 0

# ---- Windows SDK tools ------------------------------------------------------------
$sdkBin = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\makeappx.exe" -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $sdkBin) { Fail "Windows SDK not found. Install it with: winget install Microsoft.WindowsSDK.10.0.22621" }
$tools = $sdkBin.DirectoryName
$makeappx = Join-Path $tools 'makeappx.exe'
$makepri = Join-Path $tools 'makepri.exe'
$signtool = Join-Path $tools 'signtool.exe'

# ---- build the app ----------------------------------------------------------------
$exe = Join-Path $root 'src-tauri\target\release\jotr.exe'
if (-not $SkipBuild) {
  Write-Host "Building Jotr $($conf.version) (release)..." -ForegroundColor Cyan
  Push-Location $root
  try { npx tauri build --no-bundle; if ($LASTEXITCODE -ne 0) { Fail 'The app build failed.' } }
  finally { Pop-Location }
}
if (-not (Test-Path $exe)) { Fail "Missing $exe. Run without -SkipBuild." }

# ---- stage ------------------------------------------------------------------------
Write-Host "Packaging $version..." -ForegroundColor Cyan
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage | Out-Null
Copy-Item $exe (Join-Path $stage 'jotr.exe')
Copy-Item (Join-Path $here 'Assets') (Join-Path $stage 'Assets') -Recurse

$esc = { param($s) [System.Security.SecurityElement]::Escape([string]$s) }
$manifest = (Get-Content (Join-Path $here 'AppxManifest.xml') -Raw).
  Replace('{{IDENTITY_NAME}}', (& $esc $id.IdentityName)).
  Replace('{{PUBLISHER}}', (& $esc $id.Publisher)).
  Replace('{{PUBLISHER_DISPLAY_NAME}}', (& $esc $id.PublisherDisplayName)).
  Replace('{{VERSION}}', $version)
$utf8 = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText((Join-Path $stage 'AppxManifest.xml'), $manifest, $utf8)

# ---- resources.pri (lets Windows pick the right icon size and scale) ------------------
$priConfig = Join-Path $out 'priconfig.xml'
& $makepri createconfig /cf $priConfig /dq en-US /pv 10.0.0 /o | Out-Null
if ($LASTEXITCODE -ne 0) { Fail 'makepri createconfig failed.' }
# One package, not a bundle: keep every scale in resources.pri instead of splitting
# them into resources.scale-200.pri resource packs.
$cfg = [System.IO.File]::ReadAllText($priConfig) -replace '(?s)<packaging>.*?</packaging>', ''
[System.IO.File]::WriteAllText($priConfig, $cfg, $utf8)
& $makepri new /pr $stage /cf $priConfig /mn (Join-Path $stage 'AppxManifest.xml') /of (Join-Path $stage 'resources.pri') /o | Out-Null
if ($LASTEXITCODE -ne 0) { Fail 'makepri new failed.' }

# ---- pack -------------------------------------------------------------------------
$name = if ($Test) { "Jotr_$($conf.version)_x64_test.msix" } else { "Jotr_$($conf.version)_x64.msix" }
$package = Join-Path $out $name
& $makeappx pack /d $stage /p $package /o | Out-Null
if ($LASTEXITCODE -ne 0) { Fail 'makeappx pack failed (it validates the manifest; run it by hand to see why).' }

if (-not $Test) {
  Write-Host "`nStore package ready (unsigned; Microsoft signs it on upload):" -ForegroundColor Green
  Write-Host "  $package"
  exit 0
}

# ---- test signing (local install only) ---------------------------------------------
$cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $id.Publisher -and $_.FriendlyName -eq 'Jotr MSIX test' } |
  Select-Object -First 1
if (-not $cert) {
  $cert = New-SelfSignedCertificate -Type Custom -Subject $id.Publisher -FriendlyName 'Jotr MSIX test' `
    -KeyUsage DigitalSignature -CertStoreLocation Cert:\CurrentUser\My `
    -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
}
& $signtool sign /fd SHA256 /sha1 $cert.Thumbprint $package | Out-Null
if ($LASTEXITCODE -ne 0) { Fail 'signtool failed to sign the test package.' }
$cer = Join-Path $out 'jotr-test.cer'
Export-Certificate -Cert $cert -FilePath $cer | Out-Null

Write-Host "`nTest package ready (self-signed, for this PC only; do NOT upload):" -ForegroundColor Green
Write-Host "  $package"
Write-Host "`nTo install it, run once in an ADMIN PowerShell to trust the test certificate:"
Write-Host "  Import-Certificate -FilePath '$cer' -CertStoreLocation Cert:\LocalMachine\TrustedPeople"
Write-Host "then double-click the .msix, or run:  Add-AppxPackage '$package'"
