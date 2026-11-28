﻿# 打包萌宠图鉴安卓 APK（不依赖 Gradle，直接用 aapt2 + d8 + apksigner）
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File android\build.ps1

$ErrorActionPreference = 'Stop'

$root     = Split-Path -Parent $PSScriptRoot          # 工作区根目录
$sdkRoot  = 'C:\Users\Chinese\AppData\Local\Temp\petsdk'
$android  = Join-Path $sdkRoot 'sdk'
$jdk      = Join-Path $sdkRoot 'jdk'
$bt       = Join-Path $android 'build-tools\34.0.0'
$platform = Join-Path $android 'platforms\android-35\android.jar'

$src      = Join-Path $PSScriptRoot 'app\src\main'
$build    = Join-Path $PSScriptRoot 'build'
$res      = Join-Path $src 'res'
$assets   = Join-Path $src 'assets'
$javaSrc  = Join-Path $src 'java\com\pixelpets\app\MainActivity.java'
$manifest = Join-Path $src 'AndroidManifest.xml'

function Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Fail($msg) { Write-Host "!! $msg" -ForegroundColor Red; exit 1 }

if (!(Test-Path $jdk))      { Fail "缺少 JDK：$jdk" }
if (!(Test-Path $platform)) { Fail "缺少 Android SDK：$platform" }
if (!(Test-Path $bt))       { Fail "缺少 build-tools：$bt" }
$env:JAVA_HOME = $jdk
$env:PATH = (Join-Path $jdk 'bin') + ';' + $bt + ';' + $env:PATH

# 1. 清理并准备页面素材
Step '复制网页与素材到 assets/www'
if (Test-Path $build) { Remove-Item $build -Recurse -Force }
New-Item -ItemType Directory -Force $build | Out-Null
$www = Join-Path $assets 'www'
if (Test-Path $www) { Remove-Item $www -Recurse -Force }
New-Item -ItemType Directory -Force $www | Out-Null
Copy-Item (Join-Path $root 'index.html') $www
if (Test-Path (Join-Path $root 'assets')) {
    Copy-Item (Join-Path $root 'assets') $www -Recurse
} else {
    Fail '工作区缺少 assets/pets 素材目录'
}

# 2. 生成启动图标
Step '生成启动图标'
Add-Type -AssemblyName System.Drawing
$sizes = @{ 'mipmap-mdpi' = 48; 'mipmap-hdpi' = 72; 'mipmap-xhdpi' = 96; 'mipmap-xxhdpi' = 144; 'mipmap-xxxhdpi' = 192 }
foreach ($k in $sizes.Keys) {
    $size = [int]$sizes[$k]
    $dir = Join-Path $res $k
    New-Item -ItemType Directory -Force $dir | Out-Null
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $s = [float]$size

    $bg = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#2FAE6B'))
    $g.FillRectangle($bg, 0, 0, $size, $size)

    $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
    # 耳朵
    $earL = [System.Drawing.Point[]]@(
        (New-Object System.Drawing.Point([int]($s * 0.24), [int]($s * 0.40))),
        (New-Object System.Drawing.Point([int]($s * 0.30), [int]($s * 0.18))),
        (New-Object System.Drawing.Point([int]($s * 0.46), [int]($s * 0.34)))
    )
    $earR = [System.Drawing.Point[]]@(
        (New-Object System.Drawing.Point([int]($s * 0.76), [int]($s * 0.40))),
        (New-Object System.Drawing.Point([int]($s * 0.70), [int]($s * 0.18))),
        (New-Object System.Drawing.Point([int]($s * 0.54), [int]($s * 0.34)))
    )
    $g.FillPolygon($white, $earL)
    $g.FillPolygon($white, $earR)
    # 头
    $g.FillEllipse($white, $s * 0.18, $s * 0.30, $s * 0.64, $s * 0.54)
    # 眼睛
    $eye = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#1F8F58'))
    $g.FillEllipse($eye, $s * 0.33, $s * 0.47, $s * 0.09, $s * 0.12)
    $g.FillEllipse($eye, $s * 0.58, $s * 0.47, $s * 0.09, $s * 0.12)
    # 鼻子
    $g.FillEllipse($eye, $s * 0.46, $s * 0.61, $s * 0.08, $s * 0.06)

    $bmp.Save((Join-Path $dir 'ic_launcher.png'), [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

# 3. 编译资源
Step 'aapt2 编译资源'
& (Join-Path $bt 'aapt2.exe') compile --dir $res -o (Join-Path $build 'res.zip')
if ($LASTEXITCODE -ne 0) { Fail 'aapt2 compile 失败' }

$gen = Join-Path $build 'gen'
New-Item -ItemType Directory -Force $gen | Out-Null
$unsigned = Join-Path $build 'base.apk'
Step 'aapt2 链接资源'
& (Join-Path $bt 'aapt2.exe') link -o $unsigned -I $platform --manifest $manifest -A $assets `
    --java $gen --min-sdk-version 21 --target-sdk-version 34 --version-code 12 --version-name 2.9 `
    (Join-Path $build 'res.zip')
if ($LASTEXITCODE -ne 0) { Fail 'aapt2 link 失败' }

# 4. 编译 Java
Step 'javac 编译 MainActivity'
$classes = Join-Path $build 'classes'
New-Item -ItemType Directory -Force $classes | Out-Null
$rJava = Join-Path $gen 'com\pixelpets\app\R.java'
& (Join-Path $jdk 'bin\javac.exe') -encoding UTF-8 --release 8 -classpath $platform -d $classes $rJava $javaSrc
if ($LASTEXITCODE -ne 0) { Fail 'javac 失败' }

# 5. dex
Step 'd8 生成 classes.dex'
$dexOut = Join-Path $build 'dex'
New-Item -ItemType Directory -Force $dexOut | Out-Null
$classJar = Join-Path $build 'classes.jar'
& (Join-Path $jdk 'bin\jar.exe') cf $classJar -C $classes .
if ($LASTEXITCODE -ne 0) { Fail 'jar 失败' }
& (Join-Path $bt 'd8.bat') --release --min-api 21 --lib $platform --output $dexOut $classJar
if ($LASTEXITCODE -ne 0) { Fail 'd8 失败' }

# 6. 重写 APK：统一路径分隔符、resources.arsc 设为 STORED、写入 classes.dex
#    必须用 Java 工具，.NET 的 ZipArchive 无法写出真正的 STORED 条目
Step '重打包 APK'
$toolsOut = Join-Path $build 'tools'
New-Item -ItemType Directory -Force $toolsOut | Out-Null
& (Join-Path $jdk 'bin\javac.exe') -encoding UTF-8 -d $toolsOut (Join-Path $PSScriptRoot 'tools\Repack.java')
if ($LASTEXITCODE -ne 0) { Fail 'javac 失败' }
$fixed = Join-Path $build 'fixed.apk'
& (Join-Path $jdk 'bin\java.exe') -cp $toolsOut Repack $unsigned (Join-Path $dexOut 'classes.dex') $fixed
if ($LASTEXITCODE -ne 0) { Fail '重打包失败' }

# 7. 对齐
Step 'zipalign'
$aligned = Join-Path $build 'aligned.apk'
& (Join-Path $bt 'zipalign.exe') -f -p 4 $fixed $aligned
if ($LASTEXITCODE -ne 0) { Fail 'zipalign 失败' }

# 8. 签名（首次自动生成调试证书）
$ks = Join-Path $sdkRoot 'pixelpets.jks'
if (!(Test-Path $ks)) {
    Step '生成签名证书'
    & (Join-Path $jdk 'bin\keytool.exe') -genkeypair -keystore $ks -alias pixelpets `
        -keyalg RSA -keysize 2048 -validity 10000 -storepass android -keypass android `
        -dname 'CN=PixelPets, OU=Dev, O=PixelPets, L=Shanghai, ST=Shanghai, C=CN'
    if ($LASTEXITCODE -ne 0) { Fail 'keytool 失败' }
}

Step 'apksigner 签名'
$outApk = Join-Path $root 'PixelPets-v2.9.apk'
if (Test-Path $outApk) { Remove-Item $outApk -Force }
& (Join-Path $bt 'apksigner.bat') sign --ks $ks --ks-pass pass:android --key-pass pass:android `
    --min-sdk-version 21 --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true `
    --out $outApk $aligned
if ($LASTEXITCODE -ne 0) { Fail 'apksigner 失败' }

if (!(Test-Path $outApk)) { Fail '未生成 APK' }
& (Join-Path $bt 'apksigner.bat') verify $outApk
$mb = [math]::Round((Get-Item $outApk).Length / 1MB, 1)
Write-Host ''
Write-Host "完成：$outApk（$mb MB）" -ForegroundColor Green
