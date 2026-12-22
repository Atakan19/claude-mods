# Packs a folder into a zip. Compress-Archive of Windows PowerShell writes backslashes into the names, which neither
# the Stream Deck app nor the Logi Plugin Service is sure to read.
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

function New-DevicePackage([string]$Source, [string]$Package, [string]$Prefix) {
    $folder = (Get-Item $Source).FullName.TrimEnd('\')
    if (Test-Path $Package) { Remove-Item $Package }
    $zip = [IO.Compression.ZipFile]::Open($Package, 'Create')
    try {
        foreach ($file in Get-ChildItem -Recurse -File $folder) {
            $entry = $Prefix + $file.FullName.Substring($folder.Length + 1).Replace('\', '/')
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $entry)
        }
    } finally { $zip.Dispose() }
    Write-Output "Built: $Package"
}
