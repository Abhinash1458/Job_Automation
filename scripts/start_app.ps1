# Starts the JobHunt web app (API on 8010, website on 3000) and opens it.
# Keep both windows open: the daily run only happens while the app is running.
$root = Split-Path -Parent $PSScriptRoot

function Test-Port($port) {
    [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

if (Test-Port 8010) { "API is already running." }
else {
    Start-Process powershell -WindowStyle Minimized -WorkingDirectory "$root\backend" -ArgumentList @(
        "-NoExit", "-ExecutionPolicy", "Bypass", "-Command",
        "..\.venv\Scripts\python.exe -m alembic upgrade head; ..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8010")
}

if (Test-Port 3000) { "Website is already running." }
else {
    Start-Process powershell -WindowStyle Minimized -WorkingDirectory "$root\frontend" -ArgumentList @(
        "-NoExit", "-ExecutionPolicy", "Bypass", "-Command",
        "`$env:NEXT_PUBLIC_API_URL='http://127.0.0.1:8010'; npm run dev")
}

foreach ($i in 1..60) {
    if ((Test-Port 8010) -and (Test-Port 3000)) { Start-Process "http://localhost:3000"; return }
    Start-Sleep -Seconds 1
}
"The app didn't start. Look at the two minimized PowerShell windows for the reason."
