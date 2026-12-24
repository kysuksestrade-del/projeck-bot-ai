# Build APK debug Trading Bot tanpa Gradle (aapt2 + javac + d8 + apksigner).
# Pemakaian: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-apk.ps1
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$androidDir = Join-Path $root 'android'
$appMain = Join-Path $androidDir 'app\src\main'
$manifest = Join-Path $appMain 'AndroidManifest.xml'
$resDir = Join-Path $appMain 'res'
$assetsDir = Join-Path $appMain 'assets'
$javaDir = Join-Path $appMain 'java'
$buildDir = Join-Path $androidDir 'build'
$intermediate = Join-Path $buildDir 'intermediate'
$distDir = Join-Path $root 'dist'
$keystore = Join-Path $androidDir '.debug.keystore'

function Invoke-Tool {
    param([string]$Exe, [string[]]$Arguments, [string]$Label)
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Label gagal (exit code $LASTEXITCODE)." }
}

Write-Host '== Cari Android SDK =='
$sdkCandidates = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk')) | Where-Object { $_ -and (Test-Path $_) }
$sdk = $sdkCandidates | Select-Object -First 1
if (-not $sdk) { throw 'Android SDK tidak ditemukan. Set ANDROID_HOME atau install Android SDK.' }

$buildToolsDir = Get-ChildItem (Join-Path $sdk 'build-tools') -Directory -ErrorAction SilentlyContinue |
    Sort-Object { try { [version]$_.Name } catch { [version]'0.0' } } -Descending |
    Where-Object { Test-Path (Join-Path $_.FullName 'aapt2.exe') } |
    Select-Object -First 1
if (-not $buildToolsDir) { throw 'build-tools Android tidak ditemukan.' }
$buildTools = $buildToolsDir.FullName

$platformDir = Get-ChildItem (Join-Path $sdk 'platforms') -Directory -ErrorAction SilentlyContinue |
    Sort-Object { try { [version]($_.Name -replace '^android-', '') } catch { [version]'0.0' } } -Descending |
    Where-Object { Test-Path (Join-Path $_.FullName 'android.jar') } |
    Select-Object -First 1
if (-not $platformDir) { throw 'Platform Android (android.jar) tidak ditemukan.' }
$androidJar = Join-Path $platformDir.FullName 'android.jar'

$jdkCandidates = @($env:JAVA_HOME, 'C:\Program Files\Android\Android Studio\jbr', 'C:\Program Files\Android\Android Studio\jre') | Where-Object { $_ -and (Test-Path (Join-Path $_ 'bin\javac.exe')) }
$jdk = $jdkCandidates | Select-Object -First 1
if (-not $jdk) {
    $javacCmd = Get-Command javac -ErrorAction SilentlyContinue
    if ($javacCmd) { $jdk = Split-Path -Parent (Split-Path -Parent $javacCmd.Source) }
}
if (-not $jdk) { throw 'JDK (javac) tidak ditemukan. Install Android Studio atau JDK 17+.' }
$java = Join-Path $jdk 'bin\java.exe'
$javac = Join-Path $jdk 'bin\javac.exe'
$keytool = Join-Path $jdk 'bin\keytool.exe'

$aapt2 = Join-Path $buildTools 'aapt2.exe'
$zipalign = Join-Path $buildTools 'zipalign.exe'
$d8Jar = Join-Path $buildTools 'lib\d8.jar'
$apksignerJar = Join-Path $buildTools 'lib\apksigner.jar'
foreach ($tool in @($aapt2, $zipalign, $d8Jar, $apksignerJar)) {
    if (-not (Test-Path $tool)) { throw "Tool build tidak ditemukan: $tool" }
}
Write-Host "SDK        : $sdk"
Write-Host "Build-tools: $($buildToolsDir.Name)"
Write-Host "Platform   : $($platformDir.Name)"
Write-Host "JDK        : $jdk"

Write-Host '== Build bundle web & ikon =='
Invoke-Tool -Exe 'node' -Arguments @((Join-Path $PSScriptRoot 'build-web.mjs')) -Label 'build-web'
Invoke-Tool -Exe 'node' -Arguments @((Join-Path $PSScriptRoot 'make-icon.mjs')) -Label 'make-icon'

if (Test-Path $intermediate) { Remove-Item -Recurse -Force $intermediate }
New-Item -ItemType Directory -Force -Path $intermediate, $distDir | Out-Null
$resZip = Join-Path $intermediate 'resources.zip'
$baseApk = Join-Path $intermediate 'base.apk'
$genDir = Join-Path $intermediate 'gen'
$classesDir = Join-Path $intermediate 'classes'
$dexDir = Join-Path $intermediate 'dex'
$alignedApk = Join-Path $intermediate 'aligned.apk'
$finalApk = Join-Path $distDir 'TradingBot-debug.apk'
New-Item -ItemType Directory -Force -Path $genDir, $classesDir, $dexDir | Out-Null

Write-Host '== aapt2 compile =='
Invoke-Tool -Exe $aapt2 -Arguments @('compile', '--dir', $resDir, '-o', $resZip) -Label 'aapt2 compile'

Write-Host '== aapt2 link =='
Invoke-Tool -Exe $aapt2 -Arguments @(
    'link', '-o', $baseApk, '-I', $androidJar,
    '--manifest', $manifest, '-R', $resZip,
    '--java', $genDir, '--auto-add-overlay',
    '--min-sdk-version', '24', '--target-sdk-version', '35',
    '--version-code', '1', '--version-name', '1.0.0'
) -Label 'aapt2 link'

Write-Host '== javac =='
$javaSources = @(
    (Join-Path $javaDir 'com\local\tradingbot\MainActivity.java'),
    (Join-Path $genDir 'com\local\tradingbot\R.java')
)
$javacArgs = @('--release', '17', '-encoding', 'UTF-8', '-classpath', $androidJar, '-d', $classesDir) + $javaSources
Invoke-Tool -Exe $javac -Arguments $javacArgs -Label 'javac'

Write-Host '== d8 (dex) =='
$classFiles = @(Get-ChildItem -Path $classesDir -Recurse -Filter '*.class' | ForEach-Object { $_.FullName })
if ($classFiles.Count -eq 0) { throw 'Tidak ada file .class hasil kompilasi.' }
$d8Args = @('-cp', $d8Jar, 'com.android.tools.r8.D8', '--release', '--lib', $androidJar, '--min-api', '24', '--output', $dexDir) + $classFiles
Invoke-Tool -Exe $java -Arguments $d8Args -Label 'd8'
$dexFile = Join-Path $dexDir 'classes.dex'
if (-not (Test-Path $dexFile)) { throw 'classes.dex tidak dihasilkan oleh d8.' }

Write-Host '== Tambahkan classes.dex & assets ke APK =='
# Asset ditambahkan manual agar nama entri ZIP selalu memakai '/' (aapt2 -A di Windows bisa memakai '\').
foreach ($required in @('www\index.html', 'www\app.js', 'www\styles.css', 'www\core.bundle.js')) {
    if (-not (Test-Path (Join-Path $assetsDir $required))) { throw "Asset hilang: $required" }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($baseApk, 'Update')
try {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $dexFile, 'classes.dex', [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    $assetFiles = Get-ChildItem -Path $assetsDir -Recurse -File
    foreach ($assetFile in $assetFiles) {
        $relative = $assetFile.FullName.Substring($assetsDir.Length).TrimStart('\', '/') -replace '\\', '/'
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $assetFile.FullName, "assets/$relative", [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally {
    $zip.Dispose()
}

Write-Host '== zipalign =='
Invoke-Tool -Exe $zipalign -Arguments @('-f', '4', $baseApk, $alignedApk) -Label 'zipalign'

if (-not (Test-Path $keystore)) {
    Write-Host '== Buat debug keystore lokal =='
    Invoke-Tool -Exe $keytool -Arguments @(
        '-genkeypair', '-keystore', $keystore, '-storepass', 'android', '-keypass', 'android',
        '-alias', 'tradingbot', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
        '-dname', 'CN=Trading Bot, OU=Local, O=Local, L=Local, C=ID'
    ) -Label 'keytool'
}

Write-Host '== apksigner sign =='
if (Test-Path $finalApk) { Remove-Item -Force $finalApk }
Invoke-Tool -Exe $java -Arguments @(
    '-jar', $apksignerJar, 'sign', '--ks', $keystore, '--ks-key-alias', 'tradingbot',
    '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--out', $finalApk, $alignedApk
) -Label 'apksigner sign'

Write-Host '== Verifikasi APK =='
Invoke-Tool -Exe $java -Arguments @('-jar', $apksignerJar, 'verify', '--verbose', $finalApk) -Label 'apksigner verify'

$apkInfo = Get-Item $finalApk
$hash = (Get-FileHash -Path $finalApk -Algorithm SHA256).Hash
Write-Host ''
Write-Host "APK siap: $finalApk"
Write-Host "Ukuran  : $([math]::Round($apkInfo.Length / 1KB, 1)) KB"
Write-Host "SHA256  : $hash"
