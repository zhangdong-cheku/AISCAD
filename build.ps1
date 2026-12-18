param(
    [ValidateSet("None", "Lite", "Win7", "All")]
    [string]$Variant = "None",
    [ValidateSet("none", "smoke", "regression", "stress")]
    [string]$TestTier = "smoke",
    [int]$MainChunkBudgetKB = 700,
    [string]$OutDir = ""
)
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$version = if (Test-Path "VERSION") { (Get-Content "VERSION" -Raw).Trim() } else { "0.2.1" }
Write-Host "=== Building AISCAD v$version ==="

# 1. Frontend typecheck + production Vite bundle
Push-Location (Join-Path $root "studio")
try {
    Write-Host "[1/4] TypeScript strict check & Vite production build..."
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw "Studio frontend build failed (exit=$LASTEXITCODE)" }
} finally {
    Pop-Location
}

# 2. Bundle size budget check on main index-*.js entry chunk
$mainChunk = Get-ChildItem (Join-Path $root "studio\dist\assets") -Filter "index-*.js" |
    Sort-Object Length -Descending | Select-Object -First 1
if (-not $mainChunk) {
    throw "Missing studio/dist/assets/index-*.js output!"
}
$mainKB = [math]::Round($mainChunk.Length / 1KB, 1)
Write-Host "  Main entry chunk: $($mainChunk.Name) = $mainKB KB (budget <= $MainChunkBudgetKB KB)"
if ($mainKB -gt $MainChunkBudgetKB) {
    throw "Main entry chunk ($mainKB KB) exceeded budget ($MainChunkBudgetKB KB)! Check static imports into main bundle."
}

# 3. C# .NET Framework 4.0 host build
Write-Host "[2/4] Building AISCAD.exe (.NET Framework 4.0)..."
& (Join-Path $root "build-net4.ps1")

# 4. Automated verification gates
if ($TestTier -ne "none") {
    Write-Host "[3/4] Running automated test gate (Tier=$TestTier)..."
    & (Join-Path $root "tests\run.ps1") -Tier $TestTier
    if ($LASTEXITCODE -ne 0) { throw "Test gate '$TestTier' failed!" }
} else {
    Write-Host "[3/4] Skipping test gate (-TestTier none)."
}

# 5. Portable release packaging
if ($Variant -ne "None") {
    Write-Host "[4/4] Packaging release variant(s): $Variant ..."
    $outArg = if ($OutDir) { @("--out-dir", $OutDir) } else { @() }
    if ($Variant -eq "Lite" -or $Variant -eq "All") {
        & python -X utf8 tests/pack_portable.py @outArg
        if ($LASTEXITCODE -ne 0) { throw "Lite packaging failed!" }
    }
    if ($Variant -eq "Win7" -or $Variant -eq "All") {
        & python -X utf8 tests/pack_portable.py --win7-compat @outArg
        if ($LASTEXITCODE -ne 0) { throw "Win7_Compat_WASM packaging failed!" }
    }
} else {
    Write-Host "[4/4] Skipping zip packaging (-Variant None)."
}

Write-Host "=== AISCAD v$version Build Pipeline Succeeded ===" -ForegroundColor Green
