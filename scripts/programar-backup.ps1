# Programa en Windows la copia de seguridad automatica de Supabase.
# Ejecutar una sola vez (PowerShell normal, no hace falta administrador):
#   powershell -ExecutionPolicy Bypass -File scripts\programar-backup.ps1
# Opcional: -Hora "14:00"   Para quitarla: -Quitar
param(
  [string]$Hora = "14:00",
  [switch]$Quitar
)

$nombre = "AS PRO SCOUT - Copia de seguridad"

if ($Quitar) {
  Unregister-ScheduledTask -TaskName $nombre -Confirm:$false
  Write-Host "Tarea eliminada."
  exit
}

$proyecto = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
$logDir = Join-Path (Split-Path -Parent $proyecto) "BACKUPS\supabase"
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir "backup.log"

$cmd = "cd /d `"$proyecto`" && `"$node`" node_modules\tsx\dist\cli.mjs scripts\backup.ts >> `"$log`" 2>&1"
$accion = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c $cmd"
$disparador = New-ScheduledTaskTrigger -Daily -At $Hora
# Si el ordenador estaba apagado a esa hora, se hace en cuanto se encienda.
$ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)

Register-ScheduledTask -TaskName $nombre -Action $accion -Trigger $disparador -Settings $ajustes -Description "Copia completa diaria de la base de datos y archivos de Supabase en $logDir" -Force | Out-Null
Write-Host "Tarea '$nombre' programada a diario a las $Hora."
Write-Host "Copias y registro en: $logDir"
