# Post-deploy smoke: Coolify "healthy" is not enough — prove public edge matches origin.
# Usage: ./scripts/smoke-public-origin.ps1 [-OriginIp 169.58.3.171]
param(
  [string]$PublicBase = "https://thesynlab.com",
  [string]$OriginIp = "169.58.3.171",
  [string]$ExpectedAppPrefix = "v3glhaytzhlsdichhktle7t4"
)

$ErrorActionPreference = "Stop"
$failed = @()

function Get-Body([string]$Url, [string[]]$ExtraArgs = @()) {
  $raw = & curl.exe -s @ExtraArgs $Url 2>$null
  return (($raw | Out-String)).Trim()
}

function Get-Headers([string]$Url, [string[]]$ExtraArgs = @()) {
  $raw = & curl.exe -sI @ExtraArgs $Url 2>$null
  return (($raw | Out-String)).Trim()
}

Write-Host "== Origin (bypass Cloudflare) =="
$originRobots = Get-Body "$PublicBase/robots.txt" @("--resolve", "thesynlab.com:443:$OriginIp", "-k")
$originDeploy = Get-Body "$PublicBase/deploy.json" @("--resolve", "thesynlab.com:443:$OriginIp", "-k")
$originVs = Get-Headers "$PublicBase/vs/figma-vs-canva" @("--resolve", "thesynlab.com:443:$OriginIp", "-k")

if ($originRobots -notmatch "Last updated:") { $failed += "origin robots missing Last updated" }
if ($originRobots -match "Disallow: /tools/compatibility-checker") { $failed += "origin robots Disallow compatibility-checker" }
if ($originDeploy -notmatch [regex]::Escape($ExpectedAppPrefix)) { $failed += "origin deploy.json app mismatch" }
if ($originVs -notmatch "301") { $failed += "origin /vs/figma-vs-canva not 301" }

Write-Host "origin deploy.json: $originDeploy"

Write-Host "== Public (via Cloudflare) =="
$publicDeploy = Get-Body "$PublicBase/deploy.json?nocache=$(Get-Random)"
$publicVs = Get-Headers "$PublicBase/vs/figma-vs-canva"
$publicCompat = Get-Headers "$PublicBase/tools/compatibility-checker"
$publicRobots = Get-Body "$PublicBase/robots.txt?nocache=$(Get-Random)"

if ($publicDeploy -notmatch [regex]::Escape($ExpectedAppPrefix)) { $failed += "public deploy.json app mismatch (purge CF or fix origin DNS)" }
if ($publicVs -notmatch "301") { $failed += "public /vs/figma-vs-canva not 301" }
if ($publicCompat -notmatch "301") { $failed += "public /tools/compatibility-checker not 301" }
if ($publicRobots -match "Disallow: /tools/compatibility-checker") { $failed += "public robots still Disallow compatibility-checker (purge CF cache for /robots.txt)" }

if ($failed.Count -gt 0) {
  Write-Host "FAIL:" -ForegroundColor Red
  $failed | ForEach-Object { Write-Host " - $_" -ForegroundColor Red }
  exit 1
}

Write-Host "PASS: origin + public edge match canonical app $ExpectedAppPrefix" -ForegroundColor Green