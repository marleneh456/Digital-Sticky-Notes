@echo off
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
    py -3 server.py
) else (
    where python >nul 2>nul
    if errorlevel 1 (
        echo Python 3 is required. Install free Python from https://www.python.org/downloads/ and enable Add Python to PATH.
    ) else (
        python server.py
    )
)
pause
