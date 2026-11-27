param([ValidateSet("add","remove")] [string]$Action, [string]$Directory)
$previous = [Environment]::GetEnvironmentVariable("Path", "User")
$parts = @($previous -split ";" | Where-Object { $_ -and $_.TrimEnd("\") -ne $Directory.TrimEnd("\") })
if ($Action -eq "add") { $parts += $Directory }
[Environment]::SetEnvironmentVariable("Path", ($parts -join ";"), "User")
