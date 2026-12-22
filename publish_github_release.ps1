param(
    [string]$RemoteUrl = "",
    [string]$Tag = ""
)
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $repoRoot

$version = (Get-Content (Join-Path $repoRoot "VERSION") -Raw).Trim()
if (-not $Tag) { $Tag = "v$version" }

if ($RemoteUrl) {
    $existing = (& git remote 2>$null)
    if ($existing -contains "origin") {
        & git remote set-url origin $RemoteUrl
    } else {
        & git remote add origin $RemoteUrl
    }
}

Write-Host "Pushing MITNC-1.0 source repository to GitHub (branch: main)..."
& git push -u origin main

$gh = Get-Command gh -ErrorAction SilentlyContinue
$releaseFiles = Get-ChildItem (Join-Path $repoRoot "releases") -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '\.(zip|txt|json)$' } |
    Select-Object -ExpandProperty FullName

if ($gh -and $releaseFiles) {
    Write-Host "Uploading green portable executable packages to GitHub Release $Tag ..."
    & gh release create $Tag @releaseFiles --title "AISCAD $Tag — Portable Green Release (MITNC-1.0)" --notes-file (Join-Path $repoRoot "CHANGELOG.md")
} else {
    Write-Host "Tip: Install GitHub CLI (gh) or upload the archives in .\releases\ directly to GitHub Releases ($Tag)."
}
