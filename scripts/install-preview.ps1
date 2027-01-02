# Puts the newest preview build on this computer. If Swellmark is open, it waits until its owner closes it, installs, then opens it again.
# Keys and data are in the user's Swellmark folder, which the installer does not touch.
$exe = Get-ChildItem "$PSScriptRoot\..\release\preview\Swellmark-Setup-*.exe" | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $exe) { Write-Host 'No preview yet. Run: npm run preview:app -- <version>'; exit 1 }
function Test-Open { @(Get-CimInstance Win32_Process -Filter "Name='Swellmark.exe'" | Where-Object { $_.CommandLine -notmatch 'mcp\.mjs|--type=' }).Count -gt 0 }
$wasOpen = Test-Open
if ($wasOpen) { Write-Host "Close Swellmark when you are ready. $($exe.BaseName) installs then, and Swellmark opens again." }
while (Test-Open) { Start-Sleep 2 }
Write-Host "Installing $($exe.BaseName)..."
$options = '--updated', '/S'
if ($wasOpen) { $options += '--force-run' } # opens it again; if it was closed, no window jumps in front of what they are doing
$p = Start-Process $exe.FullName $options -PassThru
$p.WaitForExit() # not -Wait: that would also wait for the Swellmark it opens
$now = (Get-ItemProperty HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\* | Where-Object DisplayName -like 'Swellmark*').DisplayVersion
Write-Host "Installed version: $now"
