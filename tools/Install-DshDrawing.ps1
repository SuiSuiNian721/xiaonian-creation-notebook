param(
    [Parameter(Mandatory=$true)][string]$PackagePath,
    [string]$DshDirectory = 'F:\DSH',
    [string]$Profile = 'desktop',
    [string]$DshHome
)
$ErrorActionPreference = 'Stop'
$package = (Resolve-Path -LiteralPath $PackagePath).Path
if ([IO.Path]::GetExtension($package) -ne '.tgz') { throw '请选择构建生成的 .tgz 插件包。' }
$cli = Join-Path $DshDirectory 'resources\runtime\cli\bin\dsh.cmd'
if (-not (Test-Path -LiteralPath $cli -PathType Leaf)) { throw '未找到 DSH 桌面命令入口。' }
if ($Profile -notmatch '^[A-Za-z0-9_-]+$') { throw 'profile 名称无效。' }
$previousHome = $env:DSH_HOME
try {
    if ($DshHome) { $env:DSH_HOME = [IO.Path]::GetFullPath($DshHome) }
    $resolvedHome = if ($env:DSH_HOME) { [IO.Path]::GetFullPath($env:DSH_HOME) } else { Join-Path $env:USERPROFILE '.dsh' }
    $profileRoot = Join-Path $resolvedHome "profiles\$Profile"
    $version = (& $cli --version | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $version -ne '0.2.2-rc.1') { throw "当前插件适配 DSH 0.2.2-rc.1，检测到：$version" }
    $backup = Join-Path $profileRoot ('backups\ai-future-drawing-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
    foreach ($name in @('package.json','cordis.patch.yml','pnpm-lock.yaml','pnpm-workspace.yaml')) {
        $existing = Join-Path $profileRoot $name
        if (Test-Path -LiteralPath $existing -PathType Leaf) {
            New-Item -ItemType Directory -Path $backup -Force | Out-Null
            Copy-Item -LiteralPath $existing -Destination (Join-Path $backup $name)
        }
    }
    & $cli plugin --profile $Profile add $package
    if ($LASTEXITCODE -ne 0) { throw "DSH 插件安装失败，已有配置备份：$backup" }
    $manifest = Get-Content -LiteralPath (Join-Path $profileRoot 'package.json') -Raw -Encoding utf8 | ConvertFrom-Json
    if (-not $manifest.dependencies.'@ai-future/dsh-drawing' -or '@ai-future/dsh-drawing' -notin $manifest.dsh.profile.bundles) { throw '插件安装后的配置回读不匹配。' }
    [pscustomobject]@{ package=$package; profile=$profileRoot; backup=$backup; installed=$true } | ConvertTo-Json
} finally { $env:DSH_HOME = $previousHome }
