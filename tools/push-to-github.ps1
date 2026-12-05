# 一键把本仓库推送到 GitHub，并建一个 Release 上传 apk / exe。
#
# 用法（在有网络的机器上，PowerShell）：
#   .\tools\push-to-github.ps1 -Token "github_pat_xxx"
#   .\tools\push-to-github.ps1 -Token "github_pat_xxx" -Repo mahjong-coach -Private
#
# 做的四件事：
#   1. 用 /user 接口确认 token 有效，取出账号名
#   2. 建仓库（已存在就复用）
#   3. push main 分支（token 只用在这一次 push 的 URL 里，不写进 .git/config）
#   4. 建 tag v1.1 的 Release，把 dist\*.apk / dist\*.exe 传上去
#
# 如果只想手工推：git push https://<token>@github.com/<你>/<repo>.git main

param(
  [Parameter(Mandatory = $true)][string]$Token,
  [string]$Repo = 'riichi-mahjong-coach',
  [string]$Owner = '',
  [switch]$Private,
  [string]$Tag = 'v1.1'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$api = 'https://api.github.com'
$headers = @{
  Authorization        = "token $Token"
  Accept               = 'application/vnd.github+json'
  'User-Agent'         = 'riichi-mahjong-coach-packager'
  'X-GitHub-Api-Version' = '2022-11-28'
}

function Invoke-Api([string]$method, [string]$url, $body) {
  if ($null -ne $body) {
    return Invoke-RestMethod -Method $method -Uri $url -Headers $headers -Body ($body | ConvertTo-Json -Depth 5) -ContentType 'application/json'
  }
  return Invoke-RestMethod -Method $method -Uri $url -Headers $headers
}

Write-Host '1/4 校验 token ...'
$me = Invoke-Api 'GET' "$api/user" $null
if (-not $Owner) { $Owner = $me.login }
Write-Host "    账号：$Owner"

Write-Host "2/4 确保仓库 $Owner/$Repo 存在 ..."
$repoUrl = "$api/repos/$Owner/$Repo"
$exists = $true
try { Invoke-Api 'GET' $repoUrl $null | Out-Null } catch { $exists = $false }
if (-not $exists) {
  Invoke-Api 'POST' "$api/user/repos" @{ name = $Repo; private = [bool]$Private; description = '日麻教练 · 离线可用的日麻训练器（四麻/三麻、牌效分析、错题重练）' } | Out-Null
  Write-Host '    已创建'
} else {
  Write-Host '    已存在，直接复用'
}

Write-Host '3/4 推送 main ...'
if (-not (Test-Path '.git')) {
  git init | Out-Null
  git symbolic-ref HEAD refs/heads/main
}
git config user.name  $(if ($me.name) { $me.name } else { $Owner }) | Out-Null
git config user.email $(if ($me.email) { $me.email } else { "$Owner@users.noreply.github.com" }) | Out-Null
git add -A
# 没有改动时 commit 会失败，这里允许空提交
git commit -m "release: v1.1 (燕返 + 三麻自摸 + 天和/人和 + AI 鸣牌 + 八连庄/西入)" --allow-empty | Out-Null
$pushUrl = "https://$Token@github.com/$Owner/$Repo.git"
git push --set-upstream $pushUrl main
git remote remove origin 2>$null | Out-Null
git remote add origin "https://github.com/$Owner/$Repo.git"

Write-Host '4/4 建 Release 并上传安装包 ...'
$assets = @()
$assets += Get-ChildItem 'dist' -Filter '*.apk' -ErrorAction SilentlyContinue
$assets += Get-ChildItem 'dist' -Filter '*.exe' -ErrorAction SilentlyContinue
if ($assets.Count -eq 0) {
  Write-Warning 'dist\ 里没有 apk / exe，跳过 Release'
  return
}

$release = $null
try {
  $release = Invoke-Api 'GET' "$api/repos/$Owner/$Repo/releases/tags/$Tag" $null
} catch {
  $release = Invoke-Api 'POST' "$api/repos/$Owner/$Repo/releases" @{
    tag_name         = $Tag
    target_commitish = 'main'
    name             = "日麻教练 $Tag"
    body             = @'
- 燕返：立直宣言牌被荣和时不再立直，立直棒退回，并对局结束后专门讲解
- 三麻自摸结算支持六种口径（自摸损 / 千点加符 / 丸取 / 丸取2 / 折半支付 / 庄家3倍），默认折半支付
- 对照 RCR 2016 做了交叉测试，食替与双响头跳两处差异写在 README
- 修复模拟对局卡死、赤 5 无法显示、吃牌副露只有 2 张等问题
'@
    draft            = $false
    prerelease       = $false
  }
}

$uploadBase = ($release.upload_url -replace '\{.*$', '')
foreach ($f in $assets) {
  Write-Host "    上传 $($f.Name) ($([math]::Round($f.Length / 1MB, 2)) MB) ..."
  $upHeaders = @{
    Authorization  = "token $Token"
    'User-Agent'   = 'riichi-mahjong-coach-packager'
    'Content-Type' = 'application/octet-stream'
  }
  # URL 里的中文文件名和空格都要编码
  $encoded = [uri]::EscapeDataString($f.Name)
  Invoke-RestMethod -Method Post -Uri "$uploadBase`?name=$encoded" -Headers $upHeaders -InFile $f.FullName | Out-Null
}

Write-Host ''
Write-Host "完成：https://github.com/$Owner/$Repo"
Write-Host "      Release：https://github.com/$Owner/$Repo/releases/tag/$Tag"
