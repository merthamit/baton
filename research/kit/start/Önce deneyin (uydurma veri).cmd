@echo off
title Baton
rem ASCII only: cmd.exe misreads a batch file with other letters. Baton itself prints the Turkish text.
cd /d "%~dp0uygulama"
rem Only the R in this folder and its packages, whatever else this computer has.
set "R_LIBS_USER=none"
set "R_LIBS="
set "R_HOME="
set "R_PROFILE_USER="
set "R_ENVIRON_USER="
set "ASPNETCORE_ENVIRONMENT=Production"
.\Baton.Api.exe --urls http://localhost:5189 --Baton:StudyMadeUp=true --Baton:StudyFile=../deneme/vakalar.json --Baton:StudyDataPath=../deneme/veri --Baton:StudyBackupPath=../deneme/yedek
if not errorlevel 1 exit
echo.
pause
