@echo off
cd /d "%~dp0"
start "" http://localhost:8124/
python serve.py 8124
if errorlevel 1 py serve.py 8124
pause
