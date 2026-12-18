$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
$asm = [Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath .\AISCAD.exe))
$recommend = $asm.GetType('OpenScadGreen.NanbeigeAiManager').GetMethod('ComputeOptimalRecommendation', [Reflection.BindingFlags]'NonPublic,Static')
$build = $asm.GetType('OpenScadGreen.AiTurboAccelerator').GetMethod('BuildOptimalPlan')
function Test-InferenceProfile([int]$threads, [long]$total, [long]$free, [long]$vram, [int]$layers, [int]$context) {
    $hw = [Activator]::CreateInstance($asm.GetType('OpenScadGreen.AiHardwareProfile'))
    $cfg = [Activator]::CreateInstance($asm.GetType('OpenScadGreen.AiPersistentSettings'))
    $hw.LogicalCores = $hw.PhysicalCores = $threads
    $hw.TotalRamMB = $total
    $hw.AvailRamMB = $free
    if ($vram) {
        $hw.GpuName = 'Test GPU'
        $hw.HasVulkanRuntime = $hw.HasVulkanBackendDll = $true
        $hw.GpuVramMB = $vram
    }
    $null = $recommend.Invoke($null, @($hw))
    $plan = $build.Invoke($null, @($hw,$cfg,$hw.RecommendedGpuLayers,$hw.RecommendedCtxSize,$hw.RecommendedThreads,12345,'test.gguf','',$false,$null))
    if ($plan.GpuLayers -ne $layers -or $plan.CtxSize -ne $context -or $plan.DecodeThreads -gt $threads -or $plan.DecodeThreads -lt 1) { throw 'unexpected inference plan' }
    if ($free -lt 4096 -and ($plan.BatchSize -gt 256 -or $plan.UbatchSize -gt 128)) { throw 'batch too large' }
    if ($vram -lt 7500 -and $plan.KvCacheType -ne 'q8_0') {throw 'cache too large'}
    [pscustomobject]@{cores=$threads; totalMB=$total; freeMB=$free; vramMB=$vram; gpuLayers=$plan.GpuLayers; ctx=$plan.CtxSize; threads=$plan.DecodeThreads; batch=$plan.BatchSize; kv=$plan.KvCacheType}
}
$results = @(
    Test-InferenceProfile 1 4096 1900 0 0 2048
    Test-InferenceProfile 4 6144 3500 0 0 4096
    Test-InferenceProfile 8 8192 6000 0 0 8192
    Test-InferenceProfile 12 16384 3200 0 0 4096
    Test-InferenceProfile 12 16384 12000 0 0 16384
    Test-InferenceProfile 8 8192 5100 3072 20 8192
    Test-InferenceProfile 12 16384 8500 6144 99 12288
    Test-InferenceProfile 20 65536 40000 24576 99 16384
)
$qaOut = if ($env:AISCAD_QA_DIR) { $env:AISCAD_QA_DIR } else { Join-Path $env:TEMP "aiscad-qa" }
New-Item -ItemType Directory -Force $qaOut | Out-Null
$results | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath (Join-Path $qaOut "profiles.json")
$results | Format-Table
