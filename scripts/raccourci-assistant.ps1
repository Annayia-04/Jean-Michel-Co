# Crée sur le Bureau un raccourci « Jean Michel - Assistant » qui s'ouvre avec Ctrl+Alt+J.
#
# Pour la démonstration avec `npm.cmd run dev` (l'application de bureau a son propre raccourci) :
# le raccourci ouvre l'assistant dans une fenêtre Edge sans barre d'adresse.
# Windows ne déclenche la touche de raccourci que pour un raccourci posé sur le Bureau ou dans le
# menu Démarrer. Rien d'autre n'est modifié ; pour l'enlever, supprimez simplement le raccourci.
#
# Utilisation : powershell -ExecutionPolicy Bypass -File scripts\raccourci-assistant.ps1 [-Adresse http://localhost:8080]

param(
  [string]$Adresse = "http://localhost:8080"
)

$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $edge) {
  Write-Error "Microsoft Edge est introuvable sur cet ordinateur."
  exit 1
}

$bureau = [Environment]::GetFolderPath("Desktop")
$chemin = Join-Path $bureau "Jean Michel - Assistant.lnk"

$shell = New-Object -ComObject WScript.Shell
$raccourci = $shell.CreateShortcut($chemin)
$raccourci.TargetPath = $edge
$raccourci.Arguments = "--app=$($Adresse.TrimEnd('/'))/assistant"
$raccourci.Hotkey = "CTRL+ALT+J"
$raccourci.Description = "Ouvrir l'assistant Jean Michel"
$raccourci.Save()

Write-Output "Raccourci créé : $chemin (Ctrl+Alt+J)"
