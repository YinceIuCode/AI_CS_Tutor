$RootDir = Split-Path $PSScriptRoot -Parent
Set-Location $RootDir
npx --yes concurrently -k -n "BACKEND,FRONTEND" -c "cyan,magenta" `
  "cd backend && .venv\Scripts\python.exe -m uvicorn modules.api.__main__:app --reload --port 8000" `
  "npm --prefix frontend run dev"
