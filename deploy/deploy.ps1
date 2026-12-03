# Loyihani kompyuterdan serverga yuklash (har safar yangilaganda ishga tushiriladi).
# Ishlatish (loyiha papkasida):  .\deploy\deploy.ps1
#   yoki boshqa server:          .\deploy\deploy.ps1 -Server 1.2.3.4
param(
  [string]$Server = "77.216.154.211",
  [string]$User = "root"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$build = Join-Path $root "build"
$target = "$User@$Server"

Write-Host "==> Frontend build" -ForegroundColor Cyan
Push-Location (Join-Path $root "frontend")
npm run build
if ($LASTEXITCODE -ne 0) { throw "Frontend build xato" }
Pop-Location

Write-Host "==> Backend build (Linux uchun)" -ForegroundColor Cyan
if (Test-Path $build) { Remove-Item -Recurse -Force $build }
New-Item -ItemType Directory -Force (Join-Path $build "web") | Out-Null
Push-Location (Join-Path $root "backend")
$env:GOOS = "linux"; $env:GOARCH = "amd64"; $env:CGO_ENABLED = "0"
go build -trimpath -ldflags "-s -w" -o (Join-Path $build "testmarkaz") .
$code = $LASTEXITCODE
Remove-Item Env:GOOS, Env:GOARCH, Env:CGO_ENABLED
Pop-Location
if ($code -ne 0) { throw "Backend build xato" }

Copy-Item -Recurse (Join-Path $root "frontend\dist\*") (Join-Path $build "web")
Copy-Item (Join-Path $PSScriptRoot "set-webhook.sh") $build
$archive = Join-Path $root "build.tar.gz"
if (Test-Path $archive) { Remove-Item $archive }
tar -czf $archive -C $build .

Write-Host "==> Serverga yuklash ($target)" -ForegroundColor Cyan
scp $archive "${target}:/tmp/testmarkaz.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "Yuklab bo'lmadi" }

# Serverda: eski versiyani almashtirib, xizmatni qayta ishga tushirish
$remote = @'
set -e
APP=/opt/testmarkaz
rm -rf /tmp/tm && mkdir -p /tmp/tm && tar -xzf /tmp/testmarkaz.tar.gz -C /tmp/tm
install -m 755 -o testmarkaz -g testmarkaz /tmp/tm/testmarkaz $APP/testmarkaz.new
mv $APP/testmarkaz.new $APP/testmarkaz
install -m 755 /tmp/tm/set-webhook.sh $APP/set-webhook.sh
rm -rf $APP/web.new && cp -r /tmp/tm/web $APP/web.new && chown -R testmarkaz:testmarkaz $APP/web.new
rm -rf $APP/web.old && { [ -d $APP/web ] && mv $APP/web $APP/web.old || true; } && mv $APP/web.new $APP/web
rm -rf /tmp/tm /tmp/testmarkaz.tar.gz
systemctl restart testmarkaz
sleep 2
systemctl is-active testmarkaz && curl -fsS http://127.0.0.1:8080/api/health && echo
'@
ssh $target ($remote -replace "`r", "")
if ($LASTEXITCODE -ne 0) {
  Write-Host "Xizmat ishga tushmadi. Sababini ko'rish:  ssh $target journalctl -u testmarkaz -n 50" -ForegroundColor Red
  exit 1
}
Remove-Item -Recurse -Force $build, $archive
Write-Host "==> Tayyor!" -ForegroundColor Green
