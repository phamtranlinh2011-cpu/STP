$ErrorActionPreference = "Stop"

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  throw "Git chưa được cài đặt. Cài Git for Windows rồi chạy lại."
}
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  throw "GitHub CLI chưa được cài đặt. Cài gh CLI từ https://cli.github.com/ rồi chạy lại."
}

gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Bạn chưa đăng nhập GitHub CLI. Chạy: gh auth login" }
$owner = gh api user -q .login
$expectedRemote = "https://github.com/$owner/STP.git"

if (-not (Test-Path ".git")) { git init }
git branch -M main
git add .
if (git status --porcelain) { git commit -m "Initial STP project" }

$existing = gh repo view "$owner/STP" --json name -q .name 2>$null
if ($LASTEXITCODE -eq 0 -and $existing -eq "STP") {
  Write-Host "Repository $owner/STP đã tồn tại."
} else {
  gh repo create STP --private --source . --remote origin --push
  if ($LASTEXITCODE -ne 0) { throw "Không tạo được repository. Kiểm tra quyền GitHub và tên STP." }
  Write-Host "Đã tạo repository private và push source: https://github.com/$owner/STP"
  exit 0
}

$remote = git remote get-url origin 2>$null
if (-not $remote) {
  git remote add origin $expectedRemote
} elseif ($remote.TrimEnd('/') -ne $expectedRemote.TrimEnd('/') -and $remote.TrimEnd('/') -ne "git@github.com:$owner/STP.git") {
  throw "Remote origin hiện trỏ tới repository khác ($remote). Script dừng để tránh push nhầm source."
}
git push -u origin main
if ($LASTEXITCODE -ne 0) { throw "Push thất bại. Kiểm tra remote hoặc quyền ghi repository." }
Write-Host "Đã push mã nguồn lên GitHub: https://github.com/$owner/STP"
