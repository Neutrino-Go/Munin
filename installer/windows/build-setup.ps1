param(
  [Parameter(Mandatory)][string]$PayloadDirectory,
  [Parameter(Mandatory)][string]$OutputDirectory
)

$ErrorActionPreference='Stop'
$setup=$PSScriptRoot
$compiled=[IO.Path]::GetFullPath($OutputDirectory)
$payload=(Resolve-Path -LiteralPath $PayloadDirectory).Path
$metadata=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $payload 'manifest.json') | ConvertFrom-Json
$product=[Guid]::Empty
if (![Guid]::TryParseExact($metadata.productCode, 'B', [ref]$product)) {
  throw 'Setup payload manifest is missing a valid Windows Installer product code'
}
$msi=Join-Path $payload $metadata.installer
$hash=(Get-FileHash -LiteralPath $msi -Algorithm SHA256).Hash.ToLowerInvariant()
if ($hash -cne $metadata.sha256 -or
    'Munin 1.0.0.exe' -cnotin $metadata.files.path) { throw 'Setup payload failed integrity verification' }
$null=New-Item -ItemType Directory -Force -Path $compiled
$utf8=[Text.UTF8Encoding]::new($false)
$resources=New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('munin-build-'+[Guid]::NewGuid().ToString('N')))
$paths=Join-Path $resources.FullName 'payload-paths.txt'
$sha=Join-Path $resources.FullName 'payload-sha256.txt'
$productCode=Join-Path $resources.FullName 'payload-product.txt'
$compiler=Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$icon=Join-Path $setup 'MuninSetup.ico'
$manifest=Join-Path $setup 'MuninSetup.manifest'
$references=@('System.dll','System.Core.dll','System.Drawing.dll','System.Windows.Forms.dll','Accessibility.dll')
$argsCommon=@('/nologo','/codepage:65001','/langversion:5','/platform:x64','/optimize+','/warn:4',"/win32icon:$icon","/win32manifest:$manifest")
$argsCommon+=@($references|ForEach-Object{"/reference:$_"})
$argsCommon+=@(
  "/resource:$msi,Munin.Setup.Payload.msi",
  "/resource:$paths,Munin.Setup.Payload.paths",
  "/resource:$sha,Munin.Setup.Payload.sha256",
  "/resource:$productCode,Munin.Setup.Payload.product",
  ('/resource:'+(Join-Path $setup 'Brand.png')+',Munin.Setup.Brand.png'),
  ('/resource:'+(Join-Path $setup 'Illustration.png')+',Munin.Setup.Illustration.png')
)
$source=@('Program.cs','SetupEngine.cs','Destination.cs','FolderSelection.cs','WizardForm.cs') |
  ForEach-Object { Join-Path $setup $_ }
$setupFile=Join-Path $compiled 'Munin-1.0.0-Windows-x64-Setup.exe'
try {
  [IO.File]::WriteAllLines($paths,[string[]]$metadata.files.path,$utf8)
  [IO.File]::WriteAllText($sha,$hash,$utf8)
  [IO.File]::WriteAllText($productCode,$product.ToString('B').ToUpperInvariant(),$utf8)
  & $compiler @argsCommon '/target:winexe' '/main:SetupProgram' "/out:$setupFile" @source
  if ($LASTEXITCODE -ne 0) { throw 'Setup compilation failed' }
} finally {
  foreach ($file in @($paths,$sha,$productCode)) { [IO.File]::Delete($file) }
  [IO.Directory]::Delete($resources.FullName)
}
$digest=(Get-FileHash -LiteralPath $setupFile -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText($setupFile+'.sha256',$digest+'  '+[IO.Path]::GetFileName($setupFile)+"`n",$utf8)
[pscustomobject]@{Path=$setupFile;Bytes=(Get-Item -LiteralPath $setupFile).Length;SHA256=$digest}|ConvertTo-Json
