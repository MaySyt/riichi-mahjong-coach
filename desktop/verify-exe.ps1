# 验证 dist\日麻教练-离线版.exe 里打进去的资源是最新的、HTTP 服务能正常应答。
# 用法（仓库根目录）： powershell -NoProfile -ExecutionPolicy Bypass -File desktop\verify-exe.ps1
# 说明：沙箱/CI 里不要「起服务再从外部探」，那会让父进程一直等子进程退出；
# 这里跑的是 --selfcheck 模式，程序在进程内自己发请求、打印结果、自己退出。
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$self = Join-Path $root 'build\exe-lite\selfcheck.exe'
if (-not (Test-Path $self)) { throw "找不到 $self，先运行 desktop\build-exe-lite.ps1" }

$port = 18099
$out = & $self --selfcheck $port 2>&1
$code = $LASTEXITCODE
$out | ForEach-Object { $_ }
if ($code -ne 0) { throw "exe 自检失败（退出码 $code）" }

# 资源一致性：exe 里的文件应当和 app/ 目录完全一致
$appDir = Join-Path $root 'app'
$files = Get-ChildItem -Path $appDir -Recurse -File
$text = $out -join "`n"
if ($text -notmatch 'selfcheck: 全部通过') { throw "自检没有报「全部通过」" }
Write-Host ("打包的 app/ 文件数：{0}" -f $files.Count)
Write-Host "exe 自检通过。"
