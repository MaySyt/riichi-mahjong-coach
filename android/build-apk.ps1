# 离线打包 APK：只依赖本机 Android SDK + JDK，不联网。
# 用法（在仓库根目录）： powershell -ExecutionPolicy Bypass -File android\build-apk.ps1
$ErrorActionPreference = 'Stop'
# 把目录名里的数字段转成可排序的定长字符串（28.0.3 / android-35 / 37.0 都能排）
function VerKey([string]$name) {
  $nums = @([regex]::Matches($name, '\d+') | ForEach-Object { [int]$_.Value })
  while ($nums.Count -lt 3) { $nums += 0 }
  return ('{0:D4}.{1:D4}.{2:D4}' -f $nums[0], $nums[1], $nums[2])
}


$root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $root 'app\index.html'))) { throw "找不到 app\index.html，脚本应在仓库内运行" }

$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not (Test-Path $sdk)) { throw "找不到 Android SDK：$sdk" }

# 选一个可用的 build-tools（越高越好）与 platform
$bt = Get-ChildItem (Join-Path $sdk 'build-tools') -Directory |
  Where-Object { Test-Path (Join-Path $_.FullName 'aapt2.exe') } |
  Sort-Object { VerKey $_.Name } -Descending | Select-Object -First 1
if (-not $bt) { throw "SDK 里没有可用的 build-tools（需要 aapt2）" }
$btDir = $bt.FullName

$plat = Get-ChildItem (Join-Path $sdk 'platforms') -Directory |
  Where-Object { Test-Path (Join-Path $_.FullName 'android.jar') } |
  Sort-Object { VerKey $_.Name } -Descending | Select-Object -First 1
if (-not $plat) { throw "SDK 里没有 platforms/android-*/android.jar" }
$androidJar = Join-Path $plat.FullName 'android.jar'

Write-Host "SDK      : $sdk"
Write-Host "buildTool: $($btDir)"
Write-Host "platform : $($plat.Name)"

$bd = Join-Path $root 'build\android'
if (Test-Path $bd) { Remove-Item $bd -Recurse -Force }
$gen = Join-Path $bd 'gen'; $classes = Join-Path $bd 'classes'; $dex = Join-Path $bd 'dex'
New-Item -ItemType Directory -Force -Path $gen, $classes, $dex | Out-Null

# ---------- 1. 生成图标资源（仓库里原本没有 res/，@mipmap/ic_launcher 会找不到） ----------
$res = Join-Path $root 'android\res'
Add-Type -AssemblyName System.Drawing -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction SilentlyContinue
$srcIcon = Join-Path $root 'desktop\icon.png'
if (-not (Test-Path $srcIcon)) { throw "找不到图标源文件：$srcIcon" }
$src = [System.Drawing.Image]::FromFile($srcIcon)
foreach ($d in @(
    @{ dir = 'mipmap-mdpi'; size = 48 },
    @{ dir = 'mipmap-hdpi'; size = 72 },
    @{ dir = 'mipmap-xhdpi'; size = 96 },
    @{ dir = 'mipmap-xxhdpi'; size = 144 },
    @{ dir = 'mipmap-xxxhdpi'; size = 192 })) {
  $dir = Join-Path $res $d.dir
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $bmp = New-Object System.Drawing.Bitmap($d.size, $d.size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($src, 0, 0, $d.size, $d.size)
  $g.Dispose()
  $bmp.Save((Join-Path $dir 'ic_launcher.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Copy-Item (Join-Path $dir 'ic_launcher.png') (Join-Path $dir 'ic_launcher_round.png') -Force
}
$src.Dispose()
Write-Host "图标已生成：android\res\mipmap-*\ic_launcher.png"

# ---------- 2. aapt2 compile / link ----------
$resZip = Join-Path $bd 'res.zip'
& (Join-Path $btDir 'aapt2.exe') compile --dir $res -o $resZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile 失败" }

$baseApk = Join-Path $bd 'base.apk'
& (Join-Path $btDir 'aapt2.exe') link -o $baseApk `
  -I $androidJar `
  --manifest (Join-Path $root 'android\AndroidManifest.xml') `
  -A (Join-Path $root 'app') `
  --java $gen `
  $resZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 link 失败" }

# ---------- 2.5 修正压缩包内的路径分隔符 ----------
# aapt2 在 Windows 上写出来的 asset 名是 "assets\engine\agari.js"，
# 而 WebView 请求的是 "engine/agari.js"，必须统一成正斜杠，否则真机上是白屏。
$normApk = Join-Path $bd 'base-norm.apk'
$zipIn = [System.IO.Compression.ZipFile]::OpenRead($baseApk)
$zipOut = [System.IO.Compression.ZipFile]::Open($normApk, 'Create')
foreach ($e in $zipIn.Entries) {
  $name = $e.FullName.Replace('\', '/')
  $ne = $zipOut.CreateEntry($name, [System.IO.Compression.CompressionLevel]::Optimal)
  $ne.LastWriteTime = $e.LastWriteTime
  $si = $e.Open(); $di = $ne.Open()
  $si.CopyTo($di)
  $di.Dispose(); $si.Dispose()
}
$zipIn.Dispose(); $zipOut.Dispose()
$baseApk = $normApk
# ---------- 3. javac ----------
$srcJava = Join-Path $root 'android\src\com\dshgo\mahjongcoach\MainActivity.java'
$rJava = Join-Path $gen 'com\dshgo\mahjongcoach\R.java'
& javac -encoding UTF-8 -source 8 -target 8 -nowarn -bootclasspath $androidJar -classpath $gen -d $classes $srcJava $rJava
if ($LASTEXITCODE -ne 0) { throw "javac 编译失败" }

# ---------- 4. d8 转 dex ----------
$classFiles = Get-ChildItem $classes -Recurse -Filter *.class | ForEach-Object { $_.FullName }
$d8 = Join-Path $btDir 'd8.bat'
if (-not (Test-Path $d8)) { throw "找不到 d8.bat" }
& $d8 --min-api 24 --lib $androidJar --output $dex @classFiles
if ($LASTEXITCODE -ne 0) { throw "d8 失败" }
$dexFile = Join-Path $dex 'classes.dex'
if (-not (Test-Path $dexFile)) { throw "d8 没有产出 classes.dex" }

# ---------- 5. 把 classes.dex 塞进 APK ----------
$unsigned = Join-Path $bd 'unsigned.apk'
Copy-Item $baseApk $unsigned -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($unsigned, 'Update')
$entry = $zip.CreateEntry('classes.dex')
$stream = $entry.Open()
$bytes = [System.IO.File]::ReadAllBytes($dexFile)
$stream.Write($bytes, 0, $bytes.Length)
$stream.Dispose()
$zip.Dispose()

# ---------- 6. zipalign + 签名 ----------
$aligned = Join-Path $bd 'aligned.apk'
& (Join-Path $btDir 'zipalign.exe') -f -p 4 $unsigned $aligned
if ($LASTEXITCODE -ne 0) { throw "zipalign 失败" }

$ks = Join-Path $bd 'debug.keystore'
& keytool -genkeypair -keystore $ks -storepass android -keypass android `
  -alias androiddebugkey -dname "CN=Android Debug,O=Android,C=US" `
  -keyalg RSA -keysize 2048 -validity 10000 -noprompt | Out-Null
if ($LASTEXITCODE -ne 0) { throw "keytool 生成密钥失败" }

$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$apk = Join-Path $dist 'riichi-mahjong-coach.apk'
& (Join-Path $btDir 'apksigner.bat') sign --ks $ks --ks-pass pass:android --key-pass pass:android --out $apk $aligned
if ($LASTEXITCODE -ne 0) { throw "apksigner 签名失败" }

& (Join-Path $btDir 'apksigner.bat') verify --verbose $apk | Select-Object -First 6
Write-Host ""
Write-Host "APK 产出：$apk"
Write-Host ("大小：{0:N1} MB" -f ((Get-Item $apk).Length / 1MB))
