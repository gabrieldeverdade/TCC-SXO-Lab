$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$toolsRoot = Join-Path $repoRoot '.tools'
$downloads = Join-Path $toolsRoot 'downloads'
New-Item -ItemType Directory -Force -Path $downloads | Out-Null

$artifacts = @(
  @{
    Name = 'Node.js 22.19.0'
    Url = 'https://nodejs.org/dist/v22.19.0/node-v22.19.0-win-x64.zip'
    Archive = 'node-v22.19.0-win-x64.zip'
  },
  @{
    Name = 'Chrome for Testing 153.0.8010.36'
    Url = 'https://storage.googleapis.com/chrome-for-testing-public/153.0.8010.36/win64/chrome-win64.zip'
    Archive = 'chrome-win64-153.0.8010.36.zip'
  },
  @{
    Name = 'Python 3.13.7 embedded'
    Url = 'https://www.python.org/ftp/python/3.13.7/python-3.13.7-embed-amd64.zip'
    Archive = 'python-3.13.7-embed-amd64.zip'
  },
  @{
    Name = 'pip bootstrap'
    Url = 'https://bootstrap.pypa.io/get-pip.py'
    Archive = 'get-pip.py'
  }
)

foreach ($artifact in $artifacts) {
  $target = Join-Path $downloads $artifact.Archive
  if (-not (Test-Path $target) -or (Get-Item $target).Length -eq 0) {
    Write-Host "Downloading $($artifact.Name)..."
    & curl.exe -sS -L --fail --retry 2 -o $target $artifact.Url
    if ($LASTEXITCODE -ne 0) { throw "Download failed: $($artifact.Name)" }
  }
}

$nodeDir = Join-Path $toolsRoot 'node'
if (-not (Test-Path (Join-Path $nodeDir 'node.exe'))) {
  $nodeStage = Join-Path $toolsRoot 'node-stage'
  if (Test-Path $nodeStage) { Remove-Item -Recurse -Force -LiteralPath $nodeStage }
  Expand-Archive -LiteralPath (Join-Path $downloads 'node-v22.19.0-win-x64.zip') -DestinationPath $nodeStage
  Move-Item -LiteralPath (Join-Path $nodeStage 'node-v22.19.0-win-x64') -Destination $nodeDir
  Remove-Item -Recurse -Force -LiteralPath $nodeStage
}

$chromeDir = Join-Path $toolsRoot 'chrome'
if (-not (Test-Path (Join-Path $chromeDir 'chrome.exe'))) {
  $chromeStage = Join-Path $toolsRoot 'chrome-stage'
  if (Test-Path $chromeStage) { Remove-Item -Recurse -Force -LiteralPath $chromeStage }
  Expand-Archive -LiteralPath (Join-Path $downloads 'chrome-win64-153.0.8010.36.zip') -DestinationPath $chromeStage
  Move-Item -LiteralPath (Join-Path $chromeStage 'chrome-win64') -Destination $chromeDir
  Remove-Item -Recurse -Force -LiteralPath $chromeStage
}

$pythonDir = Join-Path $toolsRoot 'python'
if (-not (Test-Path (Join-Path $pythonDir 'python.exe'))) {
  New-Item -ItemType Directory -Force -Path $pythonDir | Out-Null
  Expand-Archive -LiteralPath (Join-Path $downloads 'python-3.13.7-embed-amd64.zip') -DestinationPath $pythonDir
  $pth = Join-Path $pythonDir 'python313._pth'
  (Get-Content -LiteralPath $pth) -replace '^#import site$', 'import site' | Set-Content -LiteralPath $pth -Encoding ascii
  & (Join-Path $pythonDir 'python.exe') (Join-Path $downloads 'get-pip.py') --disable-pip-version-check
}

$nodeExe = Join-Path $nodeDir 'node.exe'
$npmCli = Join-Path $nodeDir 'node_modules/npm/bin/npm-cli.js'
$pythonExe = Join-Path $pythonDir 'python.exe'
$chromeExe = Join-Path $chromeDir 'chrome.exe'

if ((& $nodeExe --version) -ne 'v22.19.0') { throw 'Node version mismatch' }
if ((& $pythonExe --version 2>&1) -notmatch '3\.13\.7') { throw 'Python version mismatch' }
$chromeVersion = (Get-Item -LiteralPath $chromeExe).VersionInfo.ProductVersion
if ($chromeVersion -notmatch '153\.0\.8010\.36') { throw "Chrome version mismatch: $chromeVersion" }

Push-Location $repoRoot
try {
  & $nodeExe $npmCli install --ignore-scripts=false
  if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }
  & $pythonExe -m pip install --disable-pip-version-check --require-hashes --requirement analysis/requirements.txt
  if ($LASTEXITCODE -ne 0) { throw 'pip install failed' }
} finally {
  Pop-Location
}

$manifest = [ordered]@{
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  platform = [Environment]::OSVersion.VersionString
  architecture = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
  tools = [ordered]@{
    node = @{ version = (& $nodeExe --version); path = '.tools/node/node.exe'; sha256 = (Get-FileHash -Algorithm SHA256 $nodeExe).Hash.ToLower() }
    chrome = @{ version = "Chrome for Testing $chromeVersion"; path = '.tools/chrome/chrome.exe'; sha256 = (Get-FileHash -Algorithm SHA256 $chromeExe).Hash.ToLower() }
    python = @{ version = (& $pythonExe --version 2>&1); path = '.tools/python/python.exe'; sha256 = (Get-FileHash -Algorithm SHA256 $pythonExe).Hash.ToLower() }
    lighthouse = @{ version = (& $nodeExe node_modules/lighthouse/cli/index.js --version); path = 'node_modules/lighthouse/cli/index.js' }
    numpy = @{ version = (& $pythonExe -c 'import numpy; print(numpy.__version__)') }
    scipy = @{ version = (& $pythonExe -c 'import scipy; print(scipy.__version__)') }
  }
  downloads = @{}
}
foreach ($artifact in $artifacts) {
  $archivePath = Join-Path $downloads $artifact.Archive
  $manifest.downloads[$artifact.Archive] = @{
    url = $artifact.Url
    sha256 = (Get-FileHash -Algorithm SHA256 $archivePath).Hash.ToLower()
    bytes = (Get-Item $archivePath).Length
  }
}
$manifestJson = $manifest | ConvertTo-Json -Depth 8
$utf8WithoutBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText(
  (Join-Path $repoRoot 'experiment/manifests/toolchain.json'),
  $manifestJson + [Environment]::NewLine,
  $utf8WithoutBom
)
Write-Host 'Exact toolchain prepared and verified.'
