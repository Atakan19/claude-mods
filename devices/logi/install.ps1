# Builds the mouse plugin on Windows and opens it: Logi Options+ then installs it.
# Without a .NET 10 SDK, Microsoft's is fetched into a temporary folder, checked and deleted again.
param([switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot '..\zip.ps1')

if (-not (Test-Path (Join-Path $env:ProgramFiles 'Logi\LogiPluginService\PluginApi.dll'))) { throw 'Logi Options+ with its plugin service is not installed.' }

$temp = Join-Path $env:TEMP ('cdeck-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$dotnet = 'dotnet'
$sdks = if (Get-Command dotnet -ErrorAction SilentlyContinue) { & dotnet --list-sdks } else { @() }
New-Item -ItemType Directory $temp | Out-Null
try {
    if (-not ($sdks -match '^10\.')) {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $releases = Invoke-RestMethod -UseBasicParsing 'https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json'
        $sdk = $releases.releases[0].sdk
        $file = $sdk.files | Where-Object { $_.name -eq 'dotnet-sdk-win-x64.zip' }
        Write-Output "Fetching the .NET SDK $($sdk.version) into $temp"
        $archive = Join-Path $temp 'sdk.zip'
        Invoke-WebRequest -UseBasicParsing $file.url -OutFile $archive
        if ((Get-FileHash $archive -Algorithm SHA512).Hash -ne $file.hash) { throw 'The SDK does not match the checksum Microsoft names.' }
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, (Join-Path $temp 'sdk'))
        $dotnet = Join-Path $temp 'sdk\dotnet.exe'
        $env:DOTNET_ROOT = Join-Path $temp 'sdk'
    }
    # What the SDK would leave in the home folder goes with the temporary one.
    $env:DOTNET_CLI_HOME = $temp
    $env:NUGET_PACKAGES = Join-Path $temp 'packages'
    $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    $env:DOTNET_NOLOGO = '1'
    $env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
    $env:DOTNET_ADD_GLOBAL_TOOLS_TO_PATH = 'false'
    & $dotnet build (Join-Path $PSScriptRoot 'src\ClaudeDeckPlugin.csproj') -c Release -nodeReuse:false -p:UseSharedCompilation=false -p:DebugType=none
    if ($LASTEXITCODE -ne 0) { throw 'The plugin did not compile.' }
} finally { Remove-Item -Recurse -Force $temp }

$package = Join-Path $PSScriptRoot 'ClaudeDeck.lplug4'
New-DevicePackage (Join-Path $PSScriptRoot 'bin') $package ''
if (-not $BuildOnly) { Start-Process $package }
