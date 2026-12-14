# Builds the folder a researcher copies from a USB stick: Baton, R with the packages of the analysis, the cases and the
# start files. Nothing has to be installed on the researcher's computer (64-bit Windows 10 or later).
#
#   powershell -ExecutionPolicy Bypass -File research/kit/build.ps1 -Cases <case file> -Out <empty folder>
#       [-Trial <folder with made-up sessions>] [-RHome <folder of R>] [-RLibrary <folder with the R packages>]
#
# The case file and the sessions are private: keep -Out outside the repository or in an ignored folder.
param(
    [Parameter(Mandatory)] [string] $Cases,
    [Parameter(Mandatory)] [string] $Out,
    [string] $Trial,
    [string] $RHome = (Get-ChildItem "$env:ProgramFiles\R\R-*" -Directory | Sort-Object Name | Select-Object -Last 1 -ExpandProperty FullName),
    [string] $RLibrary
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Out = [IO.Path]::GetFullPath($Out)
if ((Test-Path (Join-Path $Out 'veri')) -and (Get-ChildItem (Join-Path $Out 'veri') -Filter *.jsonl)) {
    throw "$Out already holds sessions. Choose another folder, so that no answer is lost."
}
function Assert-Done([string] $what) { if ($LASTEXITCODE -ne 0) { throw "$what failed ($LASTEXITCODE)." } }
function Copy-Tree([string] $from, [string] $to, [string[]] $without = @()) {
    robocopy $from $to /MIR /NFL /NDL /NJH /NJS /NP /R:1 /W:1 /XD $without | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copying $from failed ($LASTEXITCODE)." }
    $global:LASTEXITCODE = 0
}

Write-Host 'Web pages'
Push-Location (Join-Path $root 'web')
try { npx vite build --logLevel warn; Assert-Done 'The web build' } finally { Pop-Location }

Write-Host 'Baton'
$app = Join-Path $Out 'uygulama'
dotnet publish (Join-Path $root 'src\Baton.Api') -c Release -r win-x64 --self-contained -o $app -v quiet -nologo -p:DebugType=none
Assert-Done 'dotnet publish'
Copy-Tree (Join-Path $root 'web\dist') (Join-Path $app 'wwwroot')
Copy-Item (Join-Path $PSScriptRoot 'appsettings.Production.json') $app -Force
Copy-Tree (Join-Path $root 'research\analysis') (Join-Path $Out 'analiz') 'results', 'tests'

Write-Host 'R'
$r = Join-Path $Out 'R'
Copy-Tree $RHome $r 'doc', 'tests', 'Tcl'
Remove-Item (Join-Path $r 'unins*') -Force
if ($RLibrary) { $env:R_LIBS_USER = $RLibrary }
# The packages the analysis names, and everything they need.
$list = & (Join-Path $RHome 'bin\Rscript.exe') -e 'have <- installed.packages(); need <- c(\"DHARMa\",\"emmeans\",\"glmmTMB\",\"lme4\",\"lmerTest\",\"ordinal\"); all <- union(need, unlist(tools::package_dependencies(need, db = have, which = c(\"Depends\",\"Imports\",\"LinkingTo\"), recursive = TRUE))); all <- all[!have[match(all, rownames(have)), \"Priority\"] %in% \"base\"]; cat(file.path(have[match(all, rownames(have)), \"LibPath\"], all), sep = \"\n\")'
Assert-Done 'Listing the R packages'
foreach ($package in $list) {
    if (-not (Test-Path $package)) { throw "R package not found: $package" }
    Copy-Tree $package (Join-Path $r "library\$(Split-Path $package -Leaf)") 'doc', 'help', 'html', 'include', 'tests'
}

Write-Host 'Cases and start files'
foreach ($name in 'vakalar', 'veri', 'yedek') { New-Item -ItemType Directory -Force (Join-Path $Out $name) | Out-Null }
Copy-Item $Cases (Join-Path $Out 'vakalar\vakalar.json') -Force
Copy-Item (Join-Path $PSScriptRoot 'start\*.cmd') $Out -Force
Copy-Item (Join-Path $root 'web\public\*-kilavuzu.html') $Out -Force
if ($Trial) {
    $made = Join-Path $Out 'deneme'
    New-Item -ItemType Directory -Force $made | Out-Null
    Copy-Item $Cases (Join-Path $made 'vakalar.json') -Force
    Copy-Tree $Trial (Join-Path $made 'veri')
} else {
    Get-ChildItem $Out -Filter '*uydurma veri*.cmd' | Remove-Item
}

Write-Host 'Trying it: one start and the packages of R'
Push-Location (Join-Path $Out 'analiz')
try {
    $env:R_LIBS_USER = 'none' # as the start files do: packages on the researcher's computer must not get in between
    & (Join-Path $r 'bin\Rscript.exe') -e 'stopifnot(length(.libPaths()) == 1); for (p in c(\"DHARMa\",\"emmeans\",\"glmmTMB\",\"lme4\",\"lmerTest\",\"ordinal\")) suppressPackageStartupMessages(library(p, character.only = TRUE)); cat(\"R is complete\n\")'
    Assert-Done 'R in the folder'
} finally { Pop-Location }
$size = (Get-ChildItem $Out -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
Write-Host ('Ready: {0} ({1:N0} MB)' -f $Out, $size)
