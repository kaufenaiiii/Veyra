@echo off
rem Startet Veyra im Entwicklungsmodus (Doppelklick genügt).
cd /d "%~dp0"
call npm.cmd run dev
if errorlevel 1 pause
