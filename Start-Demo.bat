@echo off
title Serene Crest 360 Virtual Tour Demo
cd /d "%~dp0"
echo Starting local 360 Virtual Tour server on http://localhost:8080 ...
start "" http://localhost:8080
node server.js
pause
