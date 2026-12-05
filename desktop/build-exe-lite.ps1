# 离线打包免安装 exe：不需要 Electron / 联网，只依赖 Windows 自带的 .NET 4.x 编译器。
# 产物：dist\日麻教练-离线版.exe（单文件，双击即用，内部用系统 Edge 的“应用窗口”模式打开）
# 用法（仓库根目录）： powershell -ExecutionPolicy Bypass -File desktop\build-exe-lite.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $root 'app\index.html'))) { throw "找不到 app\index.html" }

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "找不到 .NET Framework 4 的 csc.exe" }

$bd = Join-Path $root 'build\exe-lite'
if (Test-Path $bd) { Remove-Item $bd -Recurse -Force }
New-Item -ItemType Directory -Force -Path $bd | Out-Null

# ---------- 1. 把 app/ 打成 app.zip（条目用 / 分隔） ----------
$zipPath = Join-Path $bd 'app.zip'
[System.IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $root 'app'), $zipPath,
  [System.IO.Compression.CompressionLevel]::Optimal, $false)
# .NET Framework 的 CreateFromDirectory 在 Windows 上会写反斜杠，统一改成正斜杠
$normZip = Join-Path $bd 'app-norm.zip'
$zin = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$zout = [System.IO.Compression.ZipFile]::Open($normZip, 'Create')
foreach ($e in $zin.Entries) {
  $ne = $zout.CreateEntry($e.FullName.Replace('\', '/'), [System.IO.Compression.CompressionLevel]::Optimal)
  $si = $e.Open(); $di = $ne.Open(); $si.CopyTo($di); $di.Dispose(); $si.Dispose()
}
$count = $zin.Entries.Count
$zin.Dispose(); $zout.Dispose()
Remove-Item $zipPath
Move-Item $normZip $zipPath
$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$slashed = ($zip.Entries | Where-Object { $_.FullName -match '\\' }).Count
$zip.Dispose()
if ($slashed -gt 0) { throw "app.zip 里仍有 $slashed 个反斜杠路径" }
Write-Host "app.zip：$count 个文件"

# ---------- 2. icon.png -> icon.ico（内嵌 256x256 PNG 负载） ----------
$iconSrc = Join-Path $root 'desktop\icon.png'
if (-not (Test-Path $iconSrc)) { throw "找不到 $iconSrc" }
$src = [System.Drawing.Image]::FromFile($iconSrc)
$size = 256
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.Clear([System.Drawing.Color]::Transparent)
$g.DrawImage($src, 0, 0, $size, $size)
$g.Dispose()
$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$png = $ms.ToArray()
$ms.Dispose(); $bmp.Dispose(); $src.Dispose()

$ico = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ico)
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]1)       # reserved, type=icon, count=1
$bw.Write([Byte]0); $bw.Write([Byte]0)                                  # 256x256 -> 0
$bw.Write([Byte]0); $bw.Write([Byte]0); $bw.Write([UInt16]1); $bw.Write([UInt16]32)
$bw.Write([UInt32]$png.Length); $bw.Write([UInt32]22)
$bw.Write($png)
$bw.Flush()
$icoPath = Join-Path $bd 'icon.ico'
[System.IO.File]::WriteAllBytes($icoPath, $ico.ToArray())
$bw.Dispose(); $ico.Dispose()

# ---------- 3. 编译 ----------
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$exe = Join-Path $dist '日麻教练-离线版.exe'
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'

& $csc /nologo /target:winexe /platform:anycpu /optimize+ /warn:0 `
  /win32icon:$icoPath `
  /out:$exe `
  /r:"$fw\System.IO.Compression.dll" `
  /r:"$fw\System.IO.Compression.FileSystem.dll" `
  /r:"$fw\System.Windows.Forms.dll" `
  /r:"$fw\System.Drawing.dll" `
  /resource:"$zipPath,app.zip" `
  (Join-Path $root 'desktop\lite\Program.cs')
if ($LASTEXITCODE -ne 0) { throw "csc 编译失败" }

# ---------- 4. 顺带编译一个控制台版自检程序（--selfcheck 进程内验证资源与服务）----------
$self = Join-Path $bd 'selfcheck.exe'
& $csc /nologo /target:exe /platform:anycpu /optimize+ /warn:0 `
  /out:$self `
  /r:"$fw\System.IO.Compression.dll" `
  /r:"$fw\System.IO.Compression.FileSystem.dll" `
  /r:"$fw\System.Windows.Forms.dll" `
  /r:"$fw\System.Drawing.dll" `
  /resource:"$zipPath,app.zip" `
  (Join-Path $root 'desktop\lite\Program.cs')
if ($LASTEXITCODE -ne 0) { throw "自检程序编译失败" }

Write-Host ""
Write-Host "EXE 产出：$exe"
Write-Host ("大小：{0:N2} MB" -f ((Get-Item $exe).Length / 1MB))
Write-Host "自检：powershell -NoProfile -ExecutionPolicy Bypass -File desktop\verify-exe.ps1"
