# Stop stale EnterpriseX dev servers so the next start is clean.
# Usage:
#   npm run stop                       -> all project ports
#   powershell -File scripts/stop.ps1 -Ports 8001   -> one service only
param([int[]]$Ports = @(3000, 3001, 4000, 8001))

$stopped = 0
foreach ($port in $Ports) {
  $connections = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  foreach ($connection in $connections) {
    $pidToStop = $connection.OwningProcess
    $process = Get-Process -Id $pidToStop -ErrorAction SilentlyContinue
    if ($process) {
      Write-Host "Stopping port $port owner: PID $pidToStop ($($process.ProcessName))"
      Stop-Process -Id $pidToStop -Force -ErrorAction SilentlyContinue
      $stopped++
    }
  }
}
if ($stopped -eq 0) {
  Write-Host "No EnterpriseX servers were running. Ports $($Ports -join ', ') are free."
} else {
  Write-Host "Stopped $stopped process(es). You can now start the requested service(s)."
}
