$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$lib = Join-Path $PSScriptRoot 'lib'
$dist = Join-Path $PSScriptRoot 'dist'
$appDir = Join-Path $dist 'PixelPets'
$www = Join-Path $appDir 'www'
$version = '1.0.4370.26'
$needed = @(
  'Microsoft.Web.WebView2.Core.dll',
  'Microsoft.Web.WebView2.WinForms.dll',
  'WebView2Loader.dll'
)

New-Item -ItemType Directory -Force -Path $lib | Out-Null
$missing = $needed | Where-Object { -not (Test-Path (Join-Path $lib $_)) }
if ($missing) {
  Write-Host '==> downloading WebView2 SDK'
  $pkg = Join-Path $env:TEMP "webview2-$version.nupkg"
  Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $pkg -UseBasicParsing -TimeoutSec 180
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($pkg)
  foreach ($entry in $zip.Entries) {
    if ($entry.FullName -eq 'lib/net462/Microsoft.Web.WebView2.Core.dll' -or
        $entry.FullName -eq 'lib/net462/Microsoft.Web.WebView2.WinForms.dll' -or
        $entry.FullName -eq 'runtimes/win-x64/native/WebView2Loader.dll') {
      $name = [IO.Path]::GetFileName($entry.FullName)
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $lib $name), $true)
    }
  }
  $zip.Dispose()
}

Write-Host '==> copying web assets'
if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory -Force -Path $www | Out-Null
Copy-Item (Join-Path $root 'index.html') (Join-Path $www 'index.html') -Force
Copy-Item (Join-Path $root 'assets') (Join-Path $www 'assets') -Recurse -Force
Copy-Item (Join-Path $lib '*') $appDir -Force

Write-Host '==> compiling PixelPets.exe'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw 'csc.exe not found' }
$outExe = Join-Path $appDir 'PixelPets.exe'
$args = @(
  '/nologo',
  '/target:winexe',
  '/platform:x64',
  '/optimize+',
  '/codepage:65001',
  ('/out:' + $outExe),
  '/reference:System.dll',
  '/reference:System.Core.dll',
  '/reference:System.Windows.Forms.dll',
  '/reference:System.Drawing.dll',
  ('/reference:' + (Join-Path $lib 'Microsoft.Web.WebView2.Core.dll')),
  ('/reference:' + (Join-Path $lib 'Microsoft.Web.WebView2.WinForms.dll')),
  (Join-Path $PSScriptRoot 'PixelPets.cs')
)
& $csc $args
if ($LASTEXITCODE -ne 0) { throw 'csc failed' }

Write-Host '==> packing zip'
$zipOut = Join-Path $root 'PixelPets-Windows-v3.0.zip'
if (Test-Path $zipOut) { Remove-Item $zipOut -Force }
Compress-Archive -Path $appDir -DestinationPath $zipOut -CompressionLevel Optimal

Write-Host ("OK  " + $outExe)
Write-Host ("ZIP " + $zipOut + "  " + [math]::Round((Get-Item $zipOut).Length / 1MB, 1) + " MB")
