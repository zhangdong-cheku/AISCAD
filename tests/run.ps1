param(
    [ValidateSet("smoke", "regression", "stress", "all")]
    [string]$Tier = "smoke",
    [string]$SuiteId = ""
)
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$version = if (Test-Path "VERSION") { (Get-Content "VERSION" -Raw).Trim() } else { "0.2.1" }
$runStamp = [DateTime]::Now.ToString("yyyyMMdd_HHmmss")
$externalQaBase = "H:\ZDDISK2027\aiscad-work\artifacts\qa-runs"
if (-not $env:AISCAD_QA_DIR) {
    if (Test-Path "H:\ZDDISK2027\aiscad-work") {
        $env:AISCAD_QA_DIR = Join-Path $externalQaBase "${version}_${runStamp}"
    } else {
        $env:AISCAD_QA_DIR = Join-Path $env:LOCALAPPDATA "AISCAD-dev\artifacts\${version}_${runStamp}"
    }
}
New-Item -ItemType Directory -Force $env:AISCAD_QA_DIR | Out-Null

$config = Get-Content (Join-Path $PSScriptRoot "suites.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$allowedTiers = switch ($Tier) {
    "smoke"      { @("smoke") }
    "regression" { @("smoke", "regression") }
    "stress"     { @("smoke", "regression", "stress") }
    "all"        { @("smoke", "regression", "stress") }
}

$selected = @($config.suites | Where-Object {
    if ($SuiteId) { $_.id -eq $SuiteId } else { $allowedTiers -contains $_.tier }
})

if ($selected.Count -eq 0) {
    throw "No test suites matched Tier='$Tier' SuiteId='$SuiteId'."
}

Write-Host "=== AISCAD $version Test Runner (Tier=$Tier, Count=$($selected.Count)) ==="
Write-Host "Artifacts: $($env:AISCAD_QA_DIR)"

$results = @()
$failedCount = 0
$totalSw = [Diagnostics.Stopwatch]::StartNew()
$utf8NoBom = New-Object Text.UTF8Encoding($false)

foreach ($s in $selected) {
    Write-Host "`n[$($s.tier.ToUpper())] $($s.id) — $($s.description)"
    $logFile = Join-Path $env:AISCAD_QA_DIR "$($s.id).log"
    $outTmp = Join-Path $env:AISCAD_QA_DIR "$($s.id).stdout.tmp"
    $errTmp = Join-Path $env:AISCAD_QA_DIR "$($s.id).stderr.tmp"
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $ok = $false
    $errText = ""

    $wrappedScript = @"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
`$ErrorActionPreference = 'Continue'
`$global:LASTEXITCODE = 0
try {
    $($s.command)
} catch {
    [Console]::Error.WriteLine(`$_.Exception.Message)
    exit 1
}
if (`$null -ne `$LASTEXITCODE -and `$LASTEXITCODE -ne 0) {
    exit `$LASTEXITCODE
}
exit 0
"@
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($wrappedScript))

    try {
        $prevEap = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            & powershell.exe -NoProfile -ExecutionPolicy Bypass -OutputFormat Text -EncodedCommand $encoded > $outTmp 2> $errTmp
            $exitCode = if ($null -eq $LASTEXITCODE) { 0 } else { [int]$LASTEXITCODE }
        } finally {
            $ErrorActionPreference = $prevEap
        }

        $combined = ""
        if (Test-Path $outTmp) {
            try { $combined += (Get-Content -LiteralPath $outTmp -Raw -ErrorAction SilentlyContinue) } catch {}
        }
        if (Test-Path $errTmp) {
            try {
                $errContent = Get-Content -LiteralPath $errTmp -Raw -ErrorAction SilentlyContinue
                if ($errContent) { $combined += "`n[STDERR]`n" + $errContent }
            } catch {}
        }
        [IO.File]::WriteAllText($logFile, [string]$combined, $utf8NoBom)

        if ($exitCode -ne 0) {
            throw "Command exited with code $exitCode"
        }
        $ok = $true
        Write-Host ("  PASS ({0:N2}s)" -f $sw.Elapsed.TotalSeconds) -ForegroundColor Green
    } catch {
        $failedCount++
        $errText = $_.Exception.Message
        Write-Host ("  FAIL ({0:N2}s): {1} (log: {2})" -f $sw.Elapsed.TotalSeconds, $errText, $logFile) -ForegroundColor Red
    } finally {
        Remove-Item -Force $outTmp, $errTmp -ErrorAction SilentlyContinue
    }

    $sw.Stop()
    $results += [pscustomobject]@{
        id          = $s.id
        tier        = $s.tier
        ok          = $ok
        elapsedMs   = $sw.ElapsedMilliseconds
        error       = $errText
        logPath     = $logFile
    }
}

$totalSw.Stop()
$summary = [pscustomobject]@{
    version     = $version
    tier        = $Tier
    startedAt   = $runStamp
    totalMs     = $totalSw.ElapsedMilliseconds
    passed      = @($results | Where-Object { $_.ok }).Count
    failed      = $failedCount
    qaDir       = $env:AISCAD_QA_DIR
    suites      = $results
}
$summaryPath = Join-Path $env:AISCAD_QA_DIR "summary.json"
$summary | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 -LiteralPath $summaryPath
Write-Host "`n=== Summary: $($summary.passed)/$($results.Count) passed in $([math]::Round($totalSw.Elapsed.TotalSeconds, 1))s -> $summaryPath ==="

if ($failedCount -gt 0) {
    exit 1
}
